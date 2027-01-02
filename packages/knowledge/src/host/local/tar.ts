import { createReadStream } from 'node:fs'
import { mkdir, open } from 'node:fs/promises'
import { dirname, join, normalize, sep } from 'node:path'
import { createGunzip } from 'node:zlib'

// Just enough of tar for npm's tarballs: ustar entries, with long names as GNU or pax records.

const BLOCK = 512

class Reader {
  private chunks: Buffer[] = []
  private held = 0
  private readonly iterator: AsyncIterator<Buffer>

  constructor(source: AsyncIterable<Buffer>) {
    this.iterator = source[Symbol.asyncIterator]()
  }

  /** The next `size` bytes, or `null` at the end of the stream. */
  async read(size: number): Promise<Buffer | null> {
    while (this.held < size) {
      const next = await this.iterator.next()
      if (next.done) return null
      this.chunks.push(next.value)
      this.held += next.value.length
    }
    const all = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks)
    this.chunks = [all.subarray(size)]
    this.held -= size
    return all.subarray(0, size)
  }
}

const text = (header: Buffer, from: number, length: number) => {
  const field = header.subarray(from, from + length)
  const end = field.indexOf(0)
  return field.subarray(0, end < 0 ? length : end).toString('utf8')
}

const paxPath = (data: Buffer) => /(?:^|\n)\d+ path=([^\n]*)\n/.exec(data.toString('utf8'))?.[1]

/**
 * Unpack the files of an npm tarball into `dir`, without the leading
 * `package/` folder. `keep` chooses by the path inside the package.
 */
export async function extractTarball(file: string, dir: string, keep: (path: string) => boolean = () => true): Promise<void> {
  const reader = new Reader(createReadStream(file).pipe(createGunzip()) as AsyncIterable<Buffer>)
  let longName: string | undefined
  for (;;) {
    const header = await reader.read(BLOCK)
    if (!header || header.every((byte) => byte === 0)) return
    const size = parseInt(text(header, 124, 12).trim() || '0', 8)
    const padded = Math.ceil(size / BLOCK) * BLOCK
    const type = String.fromCharCode(header[156]!)
    const prefix = text(header, 345, 155)
    const name = longName ?? (prefix ? `${prefix}/${text(header, 0, 100)}` : text(header, 0, 100))
    longName = undefined
    const data = await reader.read(padded)
    if (!data) throw new Error('a truncated tarball')
    if (type === 'L') longName = text(data, 0, size)
    else if (type === 'x') longName = paxPath(data.subarray(0, size))
    else if (type === '0' || type === '\0') {
      const path = name.slice(name.indexOf('/') + 1)
      if (!keep(path)) continue
      const target = join(dir, normalize(path))
      if (!target.startsWith(dir + sep)) throw new Error(`a tarball entry outside its folder: ${name}`)
      await mkdir(dirname(target), { recursive: true })
      const out = await open(target, 'w')
      try {
        await out.writeFile(data.subarray(0, size))
      } finally {
        await out.close()
      }
    }
  }
}
