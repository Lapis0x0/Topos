/** The port Electron gives a utility process to the app that started it. */
export interface ParentPort {
  postMessage(message: unknown): void
  on(event: 'message', listener: (event: { data: unknown }) => void): void
}

/** An app from before it was asked about proxies never answers. */
const PATIENCE = 2000

/**
 * Ask the desktop app which proxies the system has for an address. Only its
 * main process can tell: Chromium reads the system's settings there, with
 * their scripts and exceptions (apps/desktop, `answerAboutProxies`).
 */
export function systemProxyFrom(port: ParentPort): (url: string) => Promise<string> {
  const waiting = new Map<number, (proxies: string) => void>()
  let count = 0
  let silent = false
  port.on('message', ({ data }) => {
    const { type, id, proxies } = (data ?? {}) as { type?: string; id?: number; proxies?: string }
    if (type === 'proxy') waiting.get(id!)?.(proxies ?? '')
  })
  return (url) =>
    new Promise((done, fail) => {
      if (silent) return done('')
      const id = ++count
      const timer = setTimeout(() => {
        silent = true
        waiting.delete(id)
        fail(new Error('no answer'))
      }, PATIENCE)
      waiting.set(id, (proxies) => {
        clearTimeout(timer)
        waiting.delete(id)
        done(proxies)
      })
      port.postMessage({ type: 'proxy', id, url })
    })
}
