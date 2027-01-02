import { BlockList, isIP } from 'node:net'
import { Service, type Context } from '@topos/cordis'
import type { Dispatcher } from 'undici'

declare module '@topos/cordis' {
  interface Context {
    net: Net
  }
}

export interface NetConfig {
  /**
   * The proxies the system has for an address, in the words of a proxy
   * script: `PROXY 127.0.0.1:7890; DIRECT`. Without it, as on a server, the
   * environment names the proxy: `HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY` and `NO_PROXY`.
   */
  systemProxy?(url: string): Promise<string>
}

/**
 * Requests to the internet from the host (`ctx.net`). Node's own `fetch`
 * knows nothing of proxies, so everything a plugin asks of another machine
 * goes through this one.
 */
export class Net extends Service {
  private agents?: Promise<Agents>

  constructor(
    ctx: Context,
    private readonly config: NetConfig = {},
  ) {
    super(ctx, 'net')
  }

  *[Service.init]() {
    yield () => void this.agents?.then((agents) => agents.destroy())
  }

  /**
   * As the global `fetch`, by way of the person's proxy; this computer and
   * the local network are reached directly. It can be passed on as it is.
   * Give it an address, not a `Request`. Each address a redirect leads to has
   * its own way.
   */
  readonly fetch: typeof fetch = async (input, init) => {
    const { fetch } = await import('undici')
    this.agents ??= openAgents(this.config, (message) => this.ctx.logger('net').warn('%s', message))
    // the same but for its types: what Node has built in is a copy of this package
    return (fetch as unknown as typeof globalThis.fetch)(input, { ...init, dispatcher: await this.agents } as RequestInit)
  }
}

type Agents = Pick<Dispatcher, 'destroy'>

/** What a connection goes through, chosen for every request. Loaded with the first one. */
async function openAgents({ systemProxy }: NetConfig, warn: (message: string) => void): Promise<Agents> {
  const { Agent, Dispatcher, EnvHttpProxyAgent, ProxyAgent } = await import('undici')
  const direct = new Agent()
  const open = new Map<string, Dispatcher>()

  const through = (proxy: string): Dispatcher => {
    let agent = open.get(proxy)
    // as browsers do, a plain http address is asked of the proxy itself, without a tunnel
    if (!agent) open.set(proxy, (agent = new ProxyAgent({ uri: proxy, proxyTunnel: false })))
    return agent
  }

  let environment: Dispatcher | undefined
  const byEnvironment = (): Dispatcher => {
    const proxyOf = (name: string) => process.env[name] || process.env[name.toUpperCase()] || undefined
    const all = proxyOf('all_proxy')
    const httpProxy = proxyOf('http_proxy') ?? all
    const httpsProxy = proxyOf('https_proxy') ?? all
    // with a proxy for http only, it takes that one for https as well
    return new EnvHttpProxyAgent({ httpProxy, httpsProxy, proxyTunnel: false })
  }

  const wayTo = async (origin: string): Promise<Dispatcher> => {
    if (isNearby(new URL(origin).hostname)) return direct
    if (!systemProxy) return (environment ??= byEnvironment())
    const proxies = await systemProxy(origin).catch((error: unknown) => {
      warn(`the system did not say which proxy to use: ${String(error)}`)
      return ''
    })
    const proxy = firstProxy(proxies)
    if (proxy === undefined) warn(`none of the system's proxies can be used: ${proxies}`)
    return proxy ? through(proxy) : direct
  }

  class Chooser extends Dispatcher {
    override dispatch(options: Dispatcher.DispatchOptions, handler: Dispatcher.DispatchHandler): boolean {
      wayTo(String(options.origin))
        .then((agent) => agent.dispatch(options, handler))
        .catch((error: unknown) => handler.onError?.(error as Error))
      return true
    }

    override async destroy(): Promise<void> {
      await Promise.all([direct, environment, ...open.values()].map((agent) => agent?.destroy()))
    }
  }
  return new Chooser()
}

const SCHEMES: Record<string, string> = { PROXY: 'http', HTTPS: 'https', SOCKS5: 'socks5' }

/**
 * The first proxy of a proxy script's answer that can be used, as an
 * address; `null` to go without one. `undefined` when there is only a kind
 * that cannot be used, which is SOCKS 4.
 */
export function firstProxy(answer: string): string | null | undefined {
  const entries = answer.split(';').flatMap((entry) => entry.trim() || [])
  for (const entry of entries) {
    const [kind, address] = entry.split(/\s+/)
    if (kind!.toUpperCase() === 'DIRECT') return null
    const scheme = SCHEMES[kind!.toUpperCase()]
    if (scheme && address) return `${scheme}://${address}`
  }
  return entries.length ? undefined : null
}

const nearby = new BlockList()
for (const [address, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const)
  nearby.addSubnet(address, bits)
nearby.addAddress('::1', 'ipv6')
nearby.addSubnet('fc00::', 7, 'ipv6')
nearby.addSubnet('fe80::', 10, 'ipv6')

/** Whether a host is this computer or on the local network, where no proxy leads. */
export function isNearby(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  const version = isIP(host)
  if (version) return nearby.check(host, version === 6 ? 'ipv6' : 'ipv4')
  // a name without a dot is one only the local network knows, such as another container's
  return !host.includes('.') || /\.(localhost|local|lan|internal)$/.test(host)
}
