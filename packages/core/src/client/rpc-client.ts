import { Service, type Context, type Fiber } from '@topos/cordis'
import {
  CLOSE_UNAUTHORIZED,
  FILES_PATH,
  RPC_PATH,
  ToposError,
  callerContext,
  decodeMessage,
  encodeMessage,
  inspectRegistrations,
  isToposError,
  type ClientMessage,
  type HostMessage,
  type Remote,
  type RemoteEvents,
  type RemoteServices,
} from '../shared/index.ts'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    remote: RemoteClient
  }

  interface Events {
    /** The connection to the host changed state. */
    'remote/status'(status: ConnectionStatus): void
  }
}

/**
 * `connecting` until the first open and while reconnecting, `open` while
 * connected, `unauthorized` when the host rejected the token (no retry), and
 * `closed` after the client was disposed.
 */
export type ConnectionStatus = 'connecting' | 'open' | 'unauthorized' | 'closed'

export interface RemoteClientConfig {
  /** Base URL of the host, e.g. `http://127.0.0.1:43123`. */
  url: string
  /** The access token. */
  token: string
  /** Reconnect delays in milliseconds, used in order; the last one repeats. */
  backoff?: number[]
  /** How long a window may need to unload a plugin after the host did, in milliseconds. */
  parting?: number
}

/** The default of `parting`: a busy window is well behind. */
const PARTING = 5000
/** How often is looked whether the window has followed, in milliseconds. */
const LOOK = 100

/** Whether what `fiber` belongs to is unloaded, or about to be with what it is a part of. */
function isGone(fiber: Fiber): boolean {
  for (let at = fiber; at.uid !== 0; at = at.parent.fiber) if (at.uid === null) return true
  return false
}

interface PendingCall {
  resolve(value: unknown): void
  reject(error: unknown): void
}

/**
 * The client half of RPC (`ctx.remote`): one WebSocket to the host, typed
 * proxies for the services it exposes, and subscriptions to its events.
 *
 * Calls made while disconnected wait for the next connection; calls in flight
 * when the connection drops fail with `DISCONNECTED`. After a reconnect every
 * subscription is sent again, so subscribers never notice the drop.
 */
export class RemoteClient extends Service {
  private socket?: WebSocket
  private nextId = 1
  private calls = new Map<number, PendingCall>()
  /** Calls made while disconnected, sent on the next open. */
  private queue: { id: number; data: Uint8Array<ArrayBuffer> }[] = []
  private listeners = new Map<string, Set<(payload: never) => void>>()
  private attempt = 0
  private timer?: ReturnType<typeof setTimeout>
  private disposed = false
  /** The connection status, observable for the UI. */
  readonly statusObservable = new Observable<ConnectionStatus>('connecting')

  constructor(
    ctx: Context,
    private config: RemoteClientConfig,
  ) {
    super(ctx, 'remote')
  }

  *[Service.init]() {
    this.connect()
    yield () => {
      this.disposed = true
      clearTimeout(this.timer)
      this.socket?.close()
      this.queue.length = 0
      this.fail(new ToposError('DISCONNECTED', 'client stopped'))
      this.setStatus('closed')
    }
  }

  [inspectRegistrations]() {
    return Object.fromEntries([...this.listeners].map(([topic, set]) => [topic, set.size]))
  }

  get status(): ConnectionStatus {
    return this.statusObservable.getSnapshot()
  }

  /**
   * A typed proxy for the host service `name`. A plugin that is switched off
   * goes from the host and from each window in no fixed order: what it asked
   * before has no answer any more, good or bad, since its code would go on
   * with services it no longer has.
   */
  service<K extends keyof RemoteServices>(name: K): Remote<RemoteServices[K]> {
    const { fiber } = callerContext(this.ctx)
    const call = async (method: string, args: unknown[]) => {
      const answer = await this.call(name, method, args).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      )
      if ('error' in answer && isToposError(answer.error, 'UNKNOWN_METHOD')) {
        const { parting = PARTING } = this.config
        for (let waited = 0; waited < parting && !isGone(fiber); waited += LOOK) await new Promise((done) => setTimeout(done, LOOK))
      }
      if (isGone(fiber)) return new Promise(() => {})
      if ('error' in answer) throw answer.error
      return answer.value
    }
    return new Proxy({} as Remote<RemoteServices[K]>, {
      get: (_, method) => {
        if (typeof method !== 'string' || method === 'then') return undefined
        return (...args: unknown[]) => call(method, args)
      },
    })
  }

  /** Call `service.method(...args)` on the host. */
  call(service: string, method: string, args: unknown[]): Promise<unknown> {
    if (this.status === 'unauthorized') return Promise.reject(new ToposError('UNAUTHORIZED', 'the host rejected the token'))
    if (this.disposed) return Promise.reject(new ToposError('DISCONNECTED', 'client stopped'))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.calls.set(id, { resolve, reject })
      this.send({ t: 'call', id, service, method, args })
    })
  }

  /** Listen to a host event. Returns a disposer; unloading the caller also unsubscribes. */
  subscribe<K extends keyof RemoteEvents>(topic: K, listener: (payload: RemoteEvents[K]) => void): () => void {
    return this.ctx.effect(() => {
      let set = this.listeners.get(topic)
      if (!set) {
        set = new Set()
        this.listeners.set(topic, set)
        this.send({ t: 'subscribe', topic })
      }
      set.add(listener as (payload: never) => void)
      return () => {
        set.delete(listener as (payload: never) => void)
        if (set.size === 0) {
          this.listeners.delete(topic)
          if (this.status === 'open') this.send({ t: 'unsubscribe', topic })
        }
      }
    }, `remote.subscribe(${topic})`) as () => void
  }

  /** URL of a vault file served by the host (for `<img>` and other embeds). */
  fileUrl(path: string): string {
    const encoded = path.split('/').map(encodeURIComponent).join('/')
    return `${this.config.url}${FILES_PATH}${encoded}?token=${encodeURIComponent(this.config.token)}`
  }

  private connect(): void {
    const url = new URL(RPC_PATH, this.config.url)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    url.searchParams.set('token', this.config.token)
    const socket = new WebSocket(url)
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    socket.addEventListener('open', () => {
      this.attempt = 0
      for (const topic of this.listeners.keys()) socket.send(encodeMessage({ t: 'subscribe', topic }))
      for (const { data } of this.queue.splice(0)) socket.send(data)
      this.setStatus('open')
    })
    socket.addEventListener('message', (event) => {
      if (!(event.data instanceof ArrayBuffer)) return
      this.receive(decodeMessage<HostMessage>(event.data))
    })
    socket.addEventListener('close', (event) => {
      if (this.socket !== socket) return
      this.socket = undefined
      this.fail(new ToposError('DISCONNECTED', 'connection to the host was lost'))
      if (this.disposed) return
      if (event.code === CLOSE_UNAUTHORIZED) {
        this.queue.length = 0
        this.fail(new ToposError('UNAUTHORIZED', 'the host rejected the token'))
        this.setStatus('unauthorized')
        return
      }
      this.setStatus('connecting')
      const backoff = this.config.backoff ?? [200, 500, 1000, 2000, 5000]
      const delay = backoff[Math.min(this.attempt++, backoff.length - 1)]
      this.timer = setTimeout(() => this.connect(), delay)
    })
  }

  private send(message: ClientMessage): void {
    const data = encodeMessage(message)
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(data)
    else if (message.t === 'call') this.queue.push({ id: message.id, data })
  }

  private receive(message: HostMessage): void {
    if (message.t === 'event') {
      for (const listener of this.listeners.get(message.topic) ?? []) {
        try {
          listener(message.payload as never)
        } catch (error) {
          this.ctx.logger('remote').error(error)
        }
      }
      return
    }
    const pending = this.calls.get(message.id)
    if (!pending) return
    this.calls.delete(message.id)
    if (message.ok) pending.resolve(message.value)
    else pending.reject(new ToposError(message.error.code, message.error.message))
  }

  /** Reject every call already sent; calls still queued wait for the next connection. */
  private fail(error: ToposError): void {
    const queued = new Set(this.queue.map((entry) => entry.id))
    for (const [id, call] of [...this.calls]) {
      if (queued.has(id)) continue
      this.calls.delete(id)
      call.reject(error)
    }
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.status === status) return
    this.statusObservable.set(status)
    this.ctx.emit('remote/status', status)
  }
}
