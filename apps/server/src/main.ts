import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { defaultDataDir } from './data-dir.ts'
import { startHost } from './index.ts'
import { systemProxyFrom, type ParentPort } from './system-proxy.ts'

const usage = `Usage: topos-server --vault <dir> [--port 3080] [--host 127.0.0.1] [--token <token>] [--data <dir>] [--static <dir>]

  --vault   the folder of notes to serve (or TOPOS_VAULT)
  --port    port to listen on; 0 picks a free one (default 3080)
  --host    interface to bind (default 127.0.0.1; use 0.0.0.0 behind a reverse proxy)
  --token   access token (or TOPOS_TOKEN); a random one is printed when omitted
  --data    folder outside the vault for what stays on this machine, such as the keys of model
            providers (or TOPOS_DATA; default ${defaultDataDir()})
  --static  folder of the built web client (default: the one next to this server)

Requests to the internet go by the proxy in HTTPS_PROXY, HTTP_PROXY or ALL_PROXY, except to what NO_PROXY lists.`

const { values } = parseArgs({
  options: {
    vault: { type: 'string' },
    port: { type: 'string' },
    host: { type: 'string' },
    token: { type: 'string' },
    data: { type: 'string' },
    static: { type: 'string' },
    help: { type: 'boolean' },
  },
})

if (values.help) {
  console.log(usage)
  process.exit(0)
}

const vault = values.vault ?? process.env.TOPOS_VAULT
if (!vault) {
  console.error(usage)
  process.exit(2)
}

const here = dirname(fileURLToPath(import.meta.url))
const bundledClient = [resolve(here, '../../client/dist'), resolve(here, 'client')].find((dir) => existsSync(dir))
/** Electron's utility process exposes `parentPort`; the desktop app waits for the host's message on it. */
const { parentPort } = process as unknown as { parentPort?: ParentPort }
const host = await startHost({
  vault,
  port: values.port === undefined ? 3080 : Number(values.port),
  host: values.host,
  token: values.token ?? process.env.TOPOS_TOKEN,
  data: values.data ?? process.env.TOPOS_DATA,
  staticDir: values.static ?? bundledClient,
  net: parentPort && { systemProxy: systemProxyFrom(parentPort) },
})

if (parentPort) parentPort.postMessage({ type: 'ready', url: host.url, port: host.port })
else console.log(`Topos is running. Open ${host.signInUrl}`)

const stop = () => {
  void host.stop().finally(() => process.exit(0))
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
