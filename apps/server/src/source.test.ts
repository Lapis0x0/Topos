import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'

// `pnpm dev` runs the host from source in plain Node: nothing Vite or the build defines is there.
it('starts from source', async () => {
  const vault = await mkdtemp(join(tmpdir(), 'topos-source-'))
  const main = resolve(import.meta.dirname, 'main.ts')
  const child = spawn(process.execPath, ['--import', 'tsx', main, '--vault', vault, '--port', '0', '--token', 't'])
  try {
    const output = await new Promise<string>((done) => {
      let text = ''
      const read = (chunk: Buffer) => {
        text += chunk.toString()
        if (text.includes('Topos is running')) done(text)
      }
      child.stdout.on('data', read)
      child.stderr.on('data', read)
      child.on('exit', () => done(text))
    })
    expect(output).toContain('Topos is running')
  } finally {
    child.kill('SIGKILL')
    await rm(vault, { recursive: true, force: true })
  }
}, 30_000)
