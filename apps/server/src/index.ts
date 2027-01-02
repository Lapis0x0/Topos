import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { Context } from '@topos/cordis'
import { coreHost, type HostPlugin, type NetConfig } from '@topos/core/host'
import { markdownHost } from '@topos/markdown/host'
import { obsidianSyntaxHost } from '@topos/markdown-obsidian/host'
import { whiteboardMetadata } from '@topos/whiteboard/host/metadata'
import { defaultDataDir } from './data-dir.ts'

export interface HostOptions {
  /** The vault directory. */
  vault: string
  /** Where this machine keeps what does not belong in a vault, such as keys and the programs of MCP servers. Default: `defaultDataDir()`. */
  data?: string
  /** Port to listen on; 0 picks a free one. Default 3080. */
  port?: number
  /** Interface to bind. Default `127.0.0.1`. */
  host?: string
  /** Access token; a random one is generated when omitted. */
  token?: string
  /** Directory of the built web client. */
  staticDir?: string
  /** The way to other machines. Default: by the proxy the environment names, if any. */
  net?: NetConfig
}

export interface RunningHost {
  root: Context
  /** Base URL, e.g. `http://127.0.0.1:3080`. */
  url: string
  port: number
  token: string
  /** URL that opens the client already signed in. */
  signInUrl: string
  stop(): Promise<void>
}

/** The host's side of what the settings switch off, by the ids of the client's catalog (`apps/client/src/main.ts`). */
const catalog = (local: { vault: string; data: string }): HostPlugin[] => [
  {
    id: 'yolo',
    services: ['models', 'agent', 'knowledge'],
    load: async () => {
      const { yoloHost } = await import('./plugins/yolo.ts')
      return (ctx) => yoloHost(ctx, local)
    },
  },
  {
    id: 'whiteboard',
    services: ['whiteboard'],
    load: async () => (await import('@topos/whiteboard/host')).whiteboardHost,
  },
]

/**
 * Start a Topos host: the host-side plugins over `vault`, serving the web
 * client and RPC. The self-hosted server and the desktop app both run this.
 */
export async function startHost(options: HostOptions): Promise<RunningHost> {
  const token = options.token ?? randomBytes(24).toString('base64url')
  const root = new Context()
  const local = { vault: resolve(options.vault), data: resolve(options.data ?? defaultDataDir()) }
  // The host's plugins: core with what can be switched off, then what each format adds to the index.
  const fiber = root.use((ctx: Context) => {
    ctx.use(coreHost, {
      vault: local.vault,
      port: options.port ?? 3080,
      host: options.host ?? '127.0.0.1',
      token,
      staticDir: options.staticDir,
      net: options.net,
      plugins: catalog(local),
    })
    ctx.use(markdownHost)
    ctx.use(obsidianSyntaxHost)
    ctx.use(whiteboardMetadata)
  })
  await fiber
  const server = await new Promise<Context['server']>((done, fail) => {
    const started = Date.now()
    const poll = () => {
      const server = root.get('server', false)
      if (server && server.port > 0) return done(server)
      if (Date.now() - started > 10_000) return fail(new Error('the host did not start within 10 seconds'))
      setTimeout(poll, 10)
    }
    poll()
  })
  return {
    root,
    url: server.url,
    port: server.port,
    token,
    signInUrl: `${server.url}/?token=${encodeURIComponent(token)}`,
    stop: async () => {
      await fiber.dispose()
    },
  }
}
