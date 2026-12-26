import { describe, expect, it } from 'vitest'
import type { HeadingRef } from '../../shared/index.ts'
import { headingAt } from './OutlineView.tsx'
import { readable } from './Snippet.tsx'

/** `text` with its matches written `<so>`, before and after. */
const read = (marked: string) => {
  const ranges: [number, number][] = []
  let text = ''
  for (const part of marked.split(/(<[^>]*>)/)) {
    const bare = part.replace(/^<|>$/g, '')
    if (part.startsWith('<')) ranges.push([text.length, text.length + bare.length])
    text += bare
  }
  const out = readable({ line: 0, text, ranges })
  let shown = out.text
  for (const [from, to] of [...out.ranges].reverse()) shown = `${shown.slice(0, from)}<${shown.slice(from, to)}>${shown.slice(to)}`
  return shown
}

describe('readable', () => {
  it('shows links as the text they read as', () => {
    expect(read('见 [[<间隔重复>]]。')).toBe('见 <间隔重复>。')
    expect(read('见 [[间隔<重复>]]。')).toBe('见 间隔<重复>。')
    expect(read('见 [[<间隔重复#为什么>|这一节]]。')).toBe('见 <这一节>。')
    expect(read('[[甲]] 和 [[<乙>]]，还有 [[丙|别名]]')).toBe('甲 和 <乙>，还有 别名')
    expect(read('![[<图>]] [text](<a.md>) and [x]')).toBe('<图> <text> and [x]')
  })

  it('leaves out the marks of lists, headings, quotes and emphasis, unless they were searched for', () => {
    expect(read('- [ ] do **<this>** now')).toBe('do <this> now')
    expect(read('> ## a `b` ==c==')).toBe('a b c')
    expect(read('a <**>b**')).toBe('a <**>b')
    expect(read('2 * 3 * 4 and snake_case_name')).toBe('2 * 3 * 4 and snake_case_name')
  })
})

describe('headingAt', () => {
  const headings = [2, 10, 30].map((line) => ({ line, heading: {} as HeadingRef }))
  it('is the last heading at or above the line', () => {
    expect([undefined, 0, 2, 9, 10, 99].map((at) => headingAt(headings, at))).toEqual([-1, -1, 0, 0, 1, 2])
  })
})
