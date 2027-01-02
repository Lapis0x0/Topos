import { Service, type Context } from '@topos/cordis'
import type { WebSocket } from 'ws'
import {
  CLOSE_UNAUTHORIZED,
  decodeMessage,
  encodeMessage,
  inspectRegistrations,
  isToposError,
  type ClientMessage,
  type HostMessage,
  type RemoteEvents,
  type RemoteServices,
} from '../shared/index.ts'

declare module '@topos/cordis' {
  interface Context {
    rpc: RpcServer
  }

  interface Events {
    /** The last client listening to `topic` stopped, or its connection closed. */
    'rpc/unwatched'(topic: string): void
  }
}

interface Connection {
  socket: WebSocket
  topics: Set<string>
}

/**
 * The host half of RPC (`ctx.rpc`). Plugins expose services and publish
 * events here; `HostServer` hands it every authenticated WebSocket.
 *
 * `expose` and `publish` are bound to the calling plugin: an exposed service
 * disappears when the plugin that exposed it is unloaded.
 */
export class RpcServer extends Service {
  private handlers = new Map<string, object>()
  private connections = new Set<Connection>()
  /** Who waits for a service, told when it is there. */
  private awaited = new Map<string, Set<() => void>>()

  constructor(ctx: Context) {
    super(ctx, 'rpc')
  }

  /** Make `impl` callable from clients as `name`. Returns a disposer; unloading the caller also removes it. */
  expose<K extends keyof RemoteServices>(name: K, impl: RemoteServices[K]): () => void {
    return this.ctx.effect(() => {
      if (this.handlers.has(name)) throw new Error(`remote service "${name}" is already exposed`)
      this.handlers.set(name, impl as object)
      for (const tell of this.awaited.get(name) ?? []) tell()
      return () => {
        this.handlers.delete(name)
      }
    }, `rpc.expose(${name})`) as () => void
  }

  /** Wait until `name` is exposed, for `patience` milliseconds at most. */
  async whenExposed(name: string, patience: number): Promise<void> {
    if (this.handlers.has(name)) return
    const waiting = this.awaited.get(name) ?? new Set()
    this.awaited.set(name, waiting)
    await new Promise<void>((done) => {
      const end = () => {
        clearTimeout(timer)
        waiting.delete(end)
        if (waiting.size === 0) this.awaited.delete(name)
        done()
      }
      const timer = setTimeout(end, patience)
      waiting.add(end)
    })
  }

  /** Send an event to every client subscribed to `topic`. */
  publish<K extends keyof RemoteEvents>(topic: K, payload: RemoteEvents[K]): void {
    const data = encodeMessage({ t: 'event', topic, payload })
    for (const connection of this.connections) {
      if (connection.topics.has(topic)) connection.socket.send(data)
    }
  }

  [inspectRegistrations]() {
    return this.exposed()
  }

  /** Names of the currently exposed services (for tests and diagnostics). */
  exposed(): string[] {
    return [...this.handlers.keys()].sort()
  }

  /** Number of open client connections. */
  get connectionCount(): number {
    return this.connections.size
  }

  /** Take over an authenticated socket until it closes. */
  attach(socket: WebSocket): void {
    const connection: Connection = { socket, topics: new Set() }
    this.connections.add(connection)
    socket.on('close', () => {
      this.connections.delete(connection)
      for (const topic of connection.topics) this.noticeUnwatched(topic)
    })
    socket.on('message', (data, isBinary) => {
      if (!isBinary) return
      let message: ClientMessage
      try {
        message = decodeMessage<ClientMessage>(toBytes(data))
      } catch (error) {
        this.ctx.logger('rpc').warn('dropped an undecodable message: %s', error)
        return
      }
      void this.handle(connection, message)
    })
  }

  /** Whether any client listens to `topic`. */
  isWatched(topic: string): boolean {
    return [...this.connections].some((connection) => connection.topics.has(topic))
  }

  private noticeUnwatched(topic: string): void {
    if (!this.isWatched(topic)) this.ctx.emit('rpc/unwatched', topic)
  }

  /** Close every client connection with the given code (used when the token is rejected or the host stops). */
  closeAll(code = 1001, reason = 'host stopping'): void {
    for (const connection of this.connections) connection.socket.close(code, reason)
  }

  private async handle(connection: Connection, message: ClientMessage): Promise<void> {
    switch (message.t) {
      case 'subscribe':
        connection.topics.add(message.topic)
        return
      case 'unsubscribe':
        if (connection.topics.delete(message.topic)) this.noticeUnwatched(message.topic)
        return
      case 'call':
        return this.call(connection, message)
      default:
        this.ctx.logger('rpc').warn('unknown message type')
    }
  }

  private async call(connection: Connection, message: Extract<ClientMessage, { t: 'call' }>): Promise<void> {
    let reply: HostMessage
    try {
      if (!this.handlers.has(message.service)) await this.ctx.parallel('rpc/missing', message.service)
      const impl = this.handlers.get(message.service) as Record<string, unknown> | undefined
      const method = impl && !message.method.startsWith('_') ? impl[message.method] : undefined
      if (typeof method !== 'function') {
        reply = {
          t: 'result',
          id: message.id,
          ok: false,
          error: { code: 'UNKNOWN_METHOD', message: `${message.service}.${message.method} is not exposed` },
        }
      } else {
        const value = await method.apply(impl, message.args)
        reply = { t: 'result', id: message.id, ok: true, value: value ?? null }
      }
    } catch (error) {
      if (!isToposError(error)) this.ctx.logger('rpc').error(error)
      reply = {
        t: 'result',
        id: message.id,
        ok: false,
        error: isToposError(error)
          ? { code: error.code, message: error.message }
          : { code: 'INTERNAL', message: error instanceof Error ? error.message : String(error) },
      }
    }
    if (connection.socket.readyState === connection.socket.OPEN) connection.socket.send(encodeMessage(reply))
  }
}

export { CLOSE_UNAUTHORIZED }

function toBytes(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data as Buffer[]))
  throw new TypeError('unsupported WebSocket payload')
}
