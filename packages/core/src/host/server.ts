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
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
}

/**
 * The host's network face (`ctx.server`): one HTTP server that
 *
 * - upgrades `/rpc` to a WebSocket and hands it to `ctx.rpc` once the token checks out;
 * - serves vault files under `/files/…` (for images and other embeds), token required;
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
        await this.serveVaultFile(url, res)
        return
      }
      await this.serveStatic(url.pathname, res)
    } catch (error) {
      this.ctx.logger('server').error(error)
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }
  }

  private async serveVaultFile(url: URL, res: ServerResponse): Promise<void> {
    if (!this.checkToken(url.searchParams.get('token'))) {
      res.writeHead(401).end()
      return
    }
    const path = decodeURIComponent(url.pathname.slice(FILES_PATH.length))
    try {
      const data = await this.ctx.fs.read(path)
      res.writeHead(200, {
        'content-type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream',
        'content-length': data.byteLength,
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
