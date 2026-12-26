import { describe, expect, it } from 'vitest'
import { matchFiles, type SwitcherSource } from './switcher.ts'

const source: SwitcherSource = {
  files: [
    { path: 'a/间隔重复.md', mtime: 1 },
    { path: 'a/重复.md', mtime: 3 },
    { path: '重复的事/说明.md', mtime: 2 },
    { path: 'old.md', mtime: 0 },
  ],
  recent: ['old.md', 'gone.md', 'a/间隔重复.md'],
  aliases: [{ path: 'a/间隔重复.md', aliases: ['SRS', '间隔复习'] }],
}

describe('the quick switcher', () => {
  it('lists what was looked at last, then what changed last, without a query', () => {
    expect(matchFiles(source, '').map(({ path }) => path)).toEqual(['old.md', 'a/间隔重复.md', 'a/重复.md', '重复的事/说明.md'])
  })

  it('puts the exact name first, then names, then folders', () => {
    expect(matchFiles(source, '重复').map(({ path }) => path)).toEqual(['a/重复.md', 'a/间隔重复.md', '重复的事/说明.md'])
  })

  it('finds a note by an alias, and by its name when that fits as well', () => {
    expect(matchFiles(source, 'srs')).toEqual([{ path: 'a/间隔重复.md', alias: 'SRS' }])
    expect(matchFiles(source, '间隔')).toEqual([{ path: 'a/间隔重复.md' }])
    expect(matchFiles(source, 'nothing')).toEqual([])
  })
})
