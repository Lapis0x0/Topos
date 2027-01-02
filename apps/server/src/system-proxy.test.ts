import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import { systemProxyFrom, type ParentPort } from './system-proxy.ts'

afterEach(() => void vi.useRealTimers())

const portWith = (answer: (message: { id: number; url: string }, reply: (data: unknown) => void) => void) => {
  const events = new EventEmitter()
  const postMessage = vi.fn((message: unknown) => answer(message as never, (data) => events.emit('message', { data })))
  return {
    postMessage,
    on: (event: 'message', listener: (event: { data: unknown }) => void) => void events.on(event, listener),
  } satisfies ParentPort
}

it('gives every question its own answer', async () => {
  const held: (() => void)[] = []
  const ask = systemProxyFrom(portWith(({ id, url }, reply) => void held.push(() => reply({ type: 'proxy', id, proxies: `PROXY ${url}` }))))
  const answers = Promise.all([ask('a'), ask('b')])
  held.reverse().forEach((answer) => answer())
  expect(await answers).toEqual(['PROXY a', 'PROXY b'])
})

it('stops asking an app that does not answer', async () => {
  vi.useFakeTimers()
  const port = portWith(() => {})
  const ask = systemProxyFrom(port)
  const first = expect(ask('a')).rejects.toThrow('no answer')
  await vi.advanceTimersByTimeAsync(2000)
  await first
  expect(await ask('b')).toBe('')
  expect(port.postMessage).toHaveBeenCalledTimes(1)
})
