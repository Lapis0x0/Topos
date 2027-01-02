import { describe, expect, it } from 'vitest'
import { linkTo } from './link.ts'

describe('linkTo', () => {
  const files = ['a/Apple.md', 'b/Pear.md', 'c/Pear.md', 'd/paper.pdf']

  it('names a note by its name when that is enough', () => {
    expect(linkTo('a/Apple.md', 'b/Pear.md', files, true)).toBe('[[Apple]]')
    expect(linkTo('d/paper.pdf', 'b/Pear.md', files, true)).toBe('[[paper.pdf]]')
  })

  it('names the path when two files have the name', () => {
    expect(linkTo('b/Pear.md', 'a/Apple.md', files, true)).toBe('[[b/Pear]]')
  })

  it('writes a relative Markdown link without wikilinks', () => {
    expect(linkTo('a/Apple.md', 'b/Pear.md', files, false)).toBe('[Apple](../a/Apple.md)')
  })
})
