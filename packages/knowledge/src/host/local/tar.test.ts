import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { extractTarball } from './tar.ts'

let dir: string
beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), 'topos-tar-'))))
afterEach(() => rm(dir, { recursive: true, force: true }))

describe('extractTarball', () => {
  it('unpacks the files of an npm tarball, long names included, keeping only what is asked', async () => {
    const long = `dist/${'n'.repeat(120)}.js`
    await mkdir(join(dir, 'package/dist'), { recursive: true })
    await writeFile(join(dir, 'package/package.json'), '{"name":"x"}')
    await writeFile(join(dir, 'package', long), 'x'.repeat(2000))
    await writeFile(join(dir, 'package/dist/skipped.bin'), 'no')
    expect(spawnSync('tar', ['-czf', 'package.tgz', 'package'], { cwd: dir }).status).toBe(0)

    const out = join(dir, 'out')
    await extractTarball(join(dir, 'package.tgz'), out, (path) => !path.endsWith('.bin'))

    expect(await readFile(join(out, 'package.json'), 'utf8')).toBe('{"name":"x"}')
    expect(await readFile(join(out, long), 'utf8')).toHaveLength(2000)
    await expect(readFile(join(out, 'dist/skipped.bin'))).rejects.toThrow()
  })
})
