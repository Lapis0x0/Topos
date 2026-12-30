import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { WebSocketServer } from 'ws'
import { Service, type Context } from '@topos/cordis'
import { CLOSE_UNAUTHORIZED, FILES_PATH, RPC_PATH, isToposError } from '../shared/index.ts'

declare module '@topos/cordis' {
  interface Context {
    server: HostServer
  }
}

export interface HostServerConfig {
  /** Port to listen on; 0 picks a free one (read it back from `ctx.server.port`). */
  port: number
  /** Interface to bind. Default `127.0.0.1`. */
  host?: string
  /** The single user's access token. Every RPC connection and file request must carry it. */
  token: string
  /** Directory of the built web client to serve; omitted, only RPC and files are served. */
  staticDir?: string
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
  '.bmp': 'image/bmp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.3gp': 'audio/3gpp',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
}

/** The most of a file one answer to a range request holds: a player asks for the rest as it goes. */
const MAX_RANGE = 4 * 1024 * 1024

/** The part of a file of `size` bytes a `Range` header asks for: null for the whole of it, undefined when there is no such part. */
export function requestedRange(header: string | undefined, size: number): { start: number; end: number } | null | undefined {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '')
  if (!match || (match[1] === '' && match[2] === '')) return null
  const start = match[1] === '' ? Math.max(0, size - Number(match[2])) : Number(match[1])
  const end = match[1] === '' || match[2] === '' ? size : Math.min(size, Number(match[2]) + 1)
  if (start >= end) return undefined
  return { start, end: Math.min(end, start + MAX_RANGE) }
}

/**
 * The host's network face (`ctx.server`): one HTTP server that
 *
 * - upgrades `/rpc` to a WebSocket and hands it to `ctx.rpc` once the token checks out;
 * - serves vault files under `/files/…` (for images, recordings and other embeds), whole or in parts, token required;
 * - serves the built web client for every other path, falling back to `index.html`.
 *
 * The desktop app and a self-hosted deployment run exactly this; only the
 * bind address and how the token reaches the window differ.
 */
export class HostServer extends Service {
  static inject = ['rpc', 'fs']

  private http?: Server
  private readonly token: Buffer

  constructor(
    ctx: Context,
    private config: HostServerConfig,
  ) {
    super(ctx, 'server')
    this.token = Buffer.from(config.token)
  }

  /** The port actually bound. */
  get port(): number {
    const address = this.http?.address()
    return typeof address === 'object' && address ? address.port : 0
  }

  /** The base URL clients use, e.g. `http://127.0.0.1:43123`. */
  get url(): string {
    return `http://${this.config.host ?? '127.0.0.1'}:${this.port}`
  }

  async *[Service.init]() {
    const wss = new WebSocketServer({ noServer: true })
    const http = createServer((req, res) => void this.handle(req, res))
    http.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', 'http://host')
      if (url.pathname !== RPC_PATH) {
        socket.destroy()
        return
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        if (!this.checkToken(url.searchParams.get('token'))) {
          ws.close(CLOSE_UNAUTHORIZED, 'unauthorized')
          return
        }
        this.ctx.rpc.attach(ws)
      })
    })
    this.http = http
    await new Promise<void>((done, fail) => {
      http.once('error', fail)
      http.listen(this.config.port, this.config.host ?? '127.0.0.1', () => {
        http.off('error', fail)
        done()
      })
    })
    this.ctx.logger('server').info('listening on %s', this.url)
    yield async () => {
      this.ctx.rpc.closeAll()
      for (const client of wss.clients) client.terminate()
      wss.close()
      http.closeAllConnections()
      await new Promise<void>((done) => http.close(() => done()))
    }
  }

  private checkToken(candidate: string | null): boolean {
    if (candidate === null) return false
    const given = Buffer.from(candidate)
    return given.length === this.token.length && timingSafeEqual(given, this.token)
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const url = new URL(req.url ?? '/', 'http://host')
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405).end()
        return
      }
      if (url.pathname.startsWith(FILES_PATH)) {
        await this.serveVaultFile(url, req.headers.range, res)
        return
      }
      await this.serveStatic(url.pathname, res)
    } catch (error) {
      this.ctx.logger('server').error(error)
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }
  }

  private async serveVaultFile(url: URL, wanted: string | undefined, res: ServerResponse): Promise<void> {
    if (!this.checkToken(url.searchParams.get('token'))) {
      res.writeHead(401).end()
      return
    }
    const path = decodeURIComponent(url.pathname.slice(FILES_PATH.length))
    try {
      const size = (wanted !== undefined && (await this.ctx.fs.stat(path))?.size) || 0
      // a file that is not there fails when it is read
      const range = size > 0 ? requestedRange(wanted, size) : null
      if (range === undefined) {
        res.writeHead(416, { 'content-range': `bytes */${size}` }).end()
        return
      }
      const data = range ? await this.ctx.fs.readRange(path, range.start, range.end) : await this.ctx.fs.read(path)
      res.writeHead(range ? 206 : 200, {
        'content-type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream',
        'content-length': data.byteLength,
        'accept-ranges': 'bytes',
        ...(range && { 'content-range': `bytes ${range.start}-${range.start + data.byteLength - 1}/${size}` }),
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      })
      res.end(data)
    } catch (error) {
      if (isToposError(error)) {
        res.writeHead(error.code === 'INVALID_PATH' ? 400 : 404).end()
        return
      }
      throw error
    }
  }

  private async serveStatic(pathname: string, res: ServerResponse): Promise<void> {
    const dir = this.config.staticDir
    if (!dir) {
      res.writeHead(404).end()
      return
    }
    const root = resolve(dir)
    const target = normalize(join(root, decodeURIComponent(pathname)))
    const candidates = target === root || !target.startsWith(root + sep) ? [] : [target]
    candidates.push(join(root, 'index.html'))
    for (const file of candidates) {
      try {
        const info = await stat(file)
        if (!info.isFile()) continue
        const data = await readFile(file)
        const isIndex = file.endsWith('index.html')
        res.writeHead(200, {
          'content-type': MIME[extname(file)] ?? 'application/octet-stream',
          'content-length': data.byteLength,
          'cache-control': isIndex ? 'no-cache' : 'public, max-age=31536000, immutable',
        })
        res.end(data)
        return
      } catch {
        // try the next candidate
      }
    }
    res.writeHead(404).end()
  }
}
