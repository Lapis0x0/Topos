import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LocalEmbeddingCatalogEntry } from '../../domain/catalog.ts'
import { LocalModels } from './models.ts'
import { runtimeDir } from './runtime.ts'

const contents: Record<string, string> = { 'config.json': '{}', 'onnx/model_quantized.onnx': 'weights' }

const entry = (id: string): LocalEmbeddingCatalogEntry => {
  const files = Object.entries(contents).map(([path, text]) => ({
    path,
    byteSize: text.length,
    sha256: createHash('sha256').update(text).digest('hex'),
  }))
  return {
    id,
    hfRepo: `org/${id}`,
    revision: 'abc',
    displayName: id,
    languages: ['en'],
    license: 'MIT',
    dimension: 4,
    maxTokens: 512,
    pooling: 'mean',
    normalize: true,
    devices: ['cpu'],
    files,
    totalBytes: files.reduce((sum, file) => sum + file.byteSize, 0),
  }
}

let dataDir: string
const requested: string[] = []
const serve = async (url: string | URL, init?: RequestInit) => {
  requested.push(String(url))
  init?.signal?.throwIfAborted()
  const path = String(url).split('/resolve/abc/')[1]!
  return new Response(contents[path])
}

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'topos-models-'))
  requested.length = 0
  vi.stubGlobal('fetch', vi.fn(serve))
  // the engine is there already: these tests are about the weights
  await mkdir(runtimeDir(dataDir), { recursive: true })
  await writeFile(join(runtimeDir(dataDir), 'installed.json'), '{}')
})
afterEach(async () => {
  vi.unstubAllGlobals()
  await rm(dataDir, { recursive: true, force: true })
})

const create = () =>
  new LocalModels({
    dataDir,
    endpoint: () => 'https://hub.test',
    fetch: (input, init) => fetch(input, init),
    onChange: () => {},
    catalog: [entry('a'), entry('b')],
  })

describe('LocalModels', () => {
  it('starts every entry as not installed', () => {
    expect(create().snapshot()).toEqual({ a: { status: 'not-installed' }, b: { status: 'not-installed' } })
  })

  it('downloads each file at the pinned revision and becomes ready', async () => {
    const models = create()
    await models.download('a')
    expect(requested).toEqual([
      'https://hub.test/org/a/resolve/abc/config.json',
      'https://hub.test/org/a/resolve/abc/onnx/model_quantized.onnx',
    ])
    expect(models.state('a')).toEqual({ status: 'ready' })
    const again = create()
    await again.scan()
    expect(again.state('a')).toEqual({ status: 'ready' })
    expect(again.state('b')).toEqual({ status: 'not-installed' })
  })

  it('reports a failed download', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
    const models = create()
    await expect(models.download('a')).rejects.toThrow('404')
    expect(models.state('a')).toMatchObject({ status: 'failed' })
  })

  it('rejects weights that do not match their hash', async () => {
    vi.stubGlobal('fetch', async () => new Response('??'))
    const models = create()
    await expect(models.download('a')).rejects.toThrow()
    expect(models.state('a').status).toBe('failed')
  })

  it('gives the same job when asked twice, and runs one at a time', async () => {
    const models = create()
    const first = models.download('a')
    expect(models.download('a')).toBe(first)
    const second = models.download('b')
    expect(models.state('b').status).toBe('downloading')
    await Promise.all([first, second])
    expect(requested).toHaveLength(4)
    expect(requested.findIndex((url) => url.includes('/b/'))).toBe(2)
  })

  it('cancels a download that waits for its turn', async () => {
    const models = create()
    const first = models.download('a')
    const second = models.download('b')
    models.cancel('b')
    await first
    await expect(second).rejects.toThrow()
    expect(models.state('b')).toEqual({ status: 'not-installed' })
    expect(requested.some((url) => url.includes('/b/'))).toBe(false)
  })

  it('removes a model, and a new download waits for that', async () => {
    const models = create()
    await models.download('a')
    const removal = models.remove('a')
    const again = models.download('a')
    await removal
    await again
    expect(models.state('a')).toEqual({ status: 'ready' })
    await models.remove('a')
    expect(existsSync(join(models.root, 'a'))).toBe(false)
    expect(models.state('a')).toEqual({ status: 'not-installed' })
  })
})
