import { describe, expect, it } from 'vitest'
import { emptyMetadata } from './metadata.ts'
import { locateSubpath, stripBlockId } from './section.ts'

describe('link subpaths', () => {
  const text = '# A\n\nintro\n\n## B\n\nin b ^blk\n\n## C\n\nlast'
  const meta = {
    ...emptyMetadata(text),
    headings: [
      { text: 'A', level: 1, from: 0 },
      { text: 'B', level: 2, from: 12 },
      { text: 'C', level: 2, from: 29 },
    ],
    blocks: [{ id: 'blk', from: 18, to: 27 }],
  }

  it('finds a heading section up to the next heading of its level', () => {
    expect(locateSubpath(meta, 'b')).toEqual({ from: 12, to: 29, line: 4 })
    expect(text.slice(12, 29)).toBe('## B\n\nin b ^blk\n\n')
    expect(locateSubpath(meta, 'A#C')).toEqual({ from: 29, to: text.length, line: 8 })
    expect(locateSubpath(meta, 'A')!.to).toBe(text.length)
  })

  it('finds a block, and nothing for an unknown name', () => {
    expect(locateSubpath(meta, '^blk')).toEqual({ from: 18, to: 27, line: 6 })
    expect(locateSubpath(meta, '^nope')).toBeNull()
    expect(locateSubpath(meta, 'Z')).toBeNull()
  })
})

describe('block ids', () => {
  it('strips the trailing id of a block', () => {
    expect(stripBlockId('in b ^blk')).toBe('in b')
    expect(stripBlockId('no id')).toBe('no id')
  })
})
