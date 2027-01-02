import { expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { MemoryFileSystem } from '../testing/memory-fs.ts'
import { Config } from './config.ts'

const FILE = Config.pathOf('look')
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

async function setup() {
  const root = new Context()
  await root.use(MemoryFileSystem, { [FILE]: '{"size": 1}' })
  await root.use(Config)
  await root.config.ready('look')
  return { config: root.config, fs: root.fs as MemoryFileSystem, look: root.config.values('look') }
}

it('keeps an update made while the file was being read again', async () => {
  const { config, fs, look } = await setup()
  await config.update('look', { size: 2 })
  // the read that the update's own write set off answers late, with what was there then
  let answer = (_: Uint8Array) => {}
  vi.spyOn(fs, 'read').mockReturnValueOnce(new Promise((done) => (answer = done)))
  await fs.write(FILE, encode({ size: 2 }))
  await config.update('look', { width: 'full' })
  answer(encode({ size: 2 }))
  await new Promise((done) => setTimeout(done))
  expect(look.getSnapshot()).toEqual({ size: 2, width: 'full' })
  await config.update('look', { dark: true })
  expect(JSON.parse(new TextDecoder().decode(await fs.read(FILE)))).toEqual({ size: 2, width: 'full', dark: true })
})

it('writes updates in the order they were made', async () => {
  const { config, fs } = await setup()
  const write = fs.write.bind(fs)
  vi.spyOn(fs, 'write').mockImplementationOnce(async (...args) => {
    await new Promise((done) => setTimeout(done, 10))
    return write(...args)
  })
  await Promise.all([config.update('look', { size: 2 }), config.update('look', { size: 3 })])
  expect(JSON.parse(new TextDecoder().decode(await fs.read(FILE)))).toEqual({ size: 3 })
})

it('follows a change made elsewhere', async () => {
  const { config, fs, look } = await setup()
  await config.update('look', { size: 2 })
  await fs.write(FILE, encode({ size: 5 }))
  await vi.waitFor(() => expect(look.getSnapshot()).toEqual({ size: 5 }))
})

it('has written everything once the page may go', async () => {
  const root = new Context()
  await root.use(MemoryFileSystem, {})
  await root.use(Config)
  const write = root.fs.write.bind(root.fs)
  vi.spyOn(root.fs, 'write').mockImplementation(async (...args) => {
    await new Promise((done) => setTimeout(done, 10))
    return write(...args)
  })
  void root.config.update('look', { size: 2 })
  await root.parallel('client/saving')
  expect(new TextDecoder().decode(await root.fs.read(FILE))).toContain('2')
})
