import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { currentBuild, watchBuilds, type Build } from './builds.ts'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'topos-builds-'))
})
afterEach(() => rm(root, { recursive: true, force: true }))

async function publish(content: string): Promise<void> {
  await writeFile(join(root, 'next'), content)
  await rename(join(root, 'next'), join(root, 'current.json'))
}

it('reads the build to run, and none from a missing or malformed file', async () => {
  expect(await currentBuild(root)).toBeUndefined()
  await publish('{"id": "../elsewhere", "desktop": "d"}')
  expect(await currentBuild(root)).toBeUndefined()
  await publish('{"id": "a1", "desktop": "d"}')
  expect(await currentBuild(root)).toEqual({ id: 'a1', desktop: 'd' })
})

it('tells of each other build once, and not of the running one', async () => {
  await publish('{"id": "a", "desktop": "d"}')
  const seen: Build[] = []
  const stop = await watchBuilds(root, 'a', (build) => seen.push(build))
  expect(seen).toEqual([])
  await publish('{"id": "b", "desktop": "d"}')
  await vi.waitFor(() => expect(seen.map((build) => build.id)).toEqual(['b']))
  await publish('{"id": "c", "desktop": "e"}')
  await vi.waitFor(() => expect(seen.map((build) => build.id)).toEqual(['b', 'c']))
  stop()
})
