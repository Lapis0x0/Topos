import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DownloadVerificationError, downloadFileResumable } from './download.ts'

// Downloads into a real temporary directory; only `fetch` is faked, with a real stream for its body.
const mockFetch = vi.fn()

const body = (...chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
      controller.close()
    },
  })

function sha256(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

let dir: string

beforeEach(() => {
  mockFetch.mockReset()
  dir = mkdtempSync(join(tmpdir(), 'yolo-local-embedding-download-test-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('downloadFileResumable', () => {
  it('appends a 206 resume response onto the existing partial and verifies the combined hash', async () => {
    const destPath = join(dir, 'model.bin')
    const partialPath = `${destPath}.partial`
    writeFileSync(partialPath, 'hello ')
    mockFetch.mockImplementation(async () => ({
      ok: true,
      status: 206,
      statusText: 'Partial Content',
      body: body('world'),
    }))

    await downloadFileResumable({
      url: 'https://example.test/model.bin',
      fetch: mockFetch,
      destPath,
      partialPath,
      expectedByteSize: 'hello world'.length,
      checksum: { algorithm: 'sha256', hex: sha256('hello world') },
    })

    expect(readFileSync(destPath, 'utf8')).toBe('hello world')
    expect(existsSync(partialPath)).toBe(false)
    const [, init] = mockFetch.mock.calls[0] as [string, { headers: Record<string, string> }]
    expect(init.headers).toEqual({ Range: 'bytes=6-' })
  })

  it('restarts from byte 0 when the server ignores Range and returns 200', async () => {
    const destPath = join(dir, 'model.bin')
    const partialPath = `${destPath}.partial`
    writeFileSync(partialPath, 'stale-partial-from-a-previous-attempt')
    mockFetch.mockImplementation(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      body: body('full-content'),
    }))

    await downloadFileResumable({
      url: 'https://example.test/model.bin',
      fetch: mockFetch,
      destPath,
      partialPath,
      expectedByteSize: 'full-content'.length,
      checksum: { algorithm: 'sha256', hex: sha256('full-content') },
    })

    expect(readFileSync(destPath, 'utf8')).toBe('full-content')
  })

  it('throws DownloadVerificationError and leaves no dest file on a byte-count mismatch', async () => {
    const destPath = join(dir, 'model.bin')
    const partialPath = `${destPath}.partial`
    mockFetch.mockImplementation(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      body: body('short'),
    }))

    await expect(
      downloadFileResumable({
        url: 'https://example.test/model.bin',
        fetch: mockFetch,
        destPath,
        partialPath,
        expectedByteSize: 999,
        checksum: { algorithm: 'sha256', hex: sha256('short') },
      }),
    ).rejects.toBeInstanceOf(DownloadVerificationError)
    expect(existsSync(destPath)).toBe(false)
  })

  it('throws DownloadVerificationError and leaves no dest file on a SHA-256 mismatch', async () => {
    const destPath = join(dir, 'model.bin')
    const partialPath = `${destPath}.partial`
    mockFetch.mockImplementation(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      body: body('actual-content'),
    }))

    await expect(
      downloadFileResumable({
        url: 'https://example.test/model.bin',
        fetch: mockFetch,
        destPath,
        partialPath,
        expectedByteSize: 'actual-content'.length,
        checksum: { algorithm: 'sha256', hex: sha256('different-content') },
      }),
    ).rejects.toBeInstanceOf(DownloadVerificationError)
    expect(existsSync(destPath)).toBe(false)
  })

  it('keeps the partial file untouched and rejects with AbortError when cancelled mid-stream', async () => {
    const destPath = join(dir, 'model.bin')
    const partialPath = `${destPath}.partial`
    const originalPartialContent = 'already-downloaded-prefix'
    writeFileSync(partialPath, originalPartialContent)
    const controller = new AbortController()
    // nothing arrives: the cancel comes while the body is being waited for
    const stalled = new ReadableStream<Uint8Array>({ pull: () => void queueMicrotask(() => controller.abort()) })
    mockFetch.mockImplementation(async () => ({
      ok: true,
      status: 206,
      statusText: 'Partial Content',
      body: stalled,
    }))

    await expect(
      downloadFileResumable({
        url: 'https://example.test/model.bin',
        fetch: mockFetch,
        destPath,
        partialPath,
        expectedByteSize: originalPartialContent.length + 100,
        checksum: { algorithm: 'sha256', hex: sha256('irrelevant') },
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' })

    expect(existsSync(destPath)).toBe(false)
    expect(existsSync(partialPath)).toBe(true)
    expect(readFileSync(partialPath, 'utf8')).toBe(originalPartialContent)
  })

  it('rejects immediately without touching the filesystem when already aborted', async () => {
    const destPath = join(dir, 'model.bin')
    const partialPath = `${destPath}.partial`
    const controller = new AbortController()
    controller.abort()

    await expect(
      downloadFileResumable({
        url: 'https://example.test/model.bin',
        fetch: mockFetch,
        destPath,
        partialPath,
        expectedByteSize: 10,
        checksum: { algorithm: 'sha256', hex: sha256('irrelevant') },
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(mockFetch).not.toHaveBeenCalled()
    expect(existsSync(destPath)).toBe(false)
  })

  it('removes what fails the check, so that the next try starts anew', async () => {
    const destPath = join(dir, 'engine.tgz')
    const partialPath = `${destPath}.partial`
    const options = {
      url: 'https://example.test/engine.tgz',
      fetch: mockFetch,
      destPath,
      partialPath,
      checksum: { algorithm: 'sha512' as const, hex: createHash('sha512').update('good').digest('hex') },
    }
    mockFetch.mockImplementation(async () => ({ ok: true, status: 200, statusText: 'OK', body: body('bad') }))
    await expect(downloadFileResumable(options)).rejects.toBeInstanceOf(DownloadVerificationError)
    expect(existsSync(partialPath)).toBe(false)

    mockFetch.mockImplementation(async () => ({ ok: true, status: 200, statusText: 'OK', body: body('good') }))
    await downloadFileResumable(options)
    expect(mockFetch.mock.lastCall![1]).toMatchObject({ headers: {} })
    expect(readFileSync(destPath, 'utf8')).toBe('good')
  })

  it('starts over when the server has nothing past the partial', async () => {
    const destPath = join(dir, 'engine.tgz')
    const partialPath = `${destPath}.partial`
    writeFileSync(partialPath, 'a whole file that is wrong')
    mockFetch.mockImplementation(async (_url: string, init: { headers: { Range?: string } }) =>
      init.headers.Range
        ? { ok: false, status: 416, statusText: 'Range Not Satisfiable', body: null }
        : { ok: true, status: 200, statusText: 'OK', body: body('good') },
    )
    await downloadFileResumable({
      url: 'https://example.test/engine.tgz',
      fetch: mockFetch,
      destPath,
      partialPath,
      checksum: { algorithm: 'sha256', hex: sha256('good') },
    })
    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(readFileSync(destPath, 'utf8')).toBe('good')
  })
})
