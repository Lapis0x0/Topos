import { describe, expect, it } from 'vitest'
import type { HeadingRef } from '../../shared/index.ts'
import { headingAt } from './OutlineView.tsx'
import { withoutBrackets } from './Snippet.tsx'

const line = (...parts: (string | [string])[]) =>
  parts.map((part) => (typeof part === 'string' ? { text: part, mark: false } : { text: part[0], mark: true }))
const read = (...parts: (string | [string])[]) =>
  withoutBrackets(line(...parts))
    .map((part) => (part.mark ? `<${part.text}>` : part.text))
    .join('')

describe('withoutBrackets', () => {
  it('shows a marked link as the text it reads as', () => {
    expect(read('见 [[', ['间隔重复'], ']]。')).toBe('见 <间隔重复>。')
    expect(read('见 [[', ['间隔重复'], '#为什么|这一节]]。')).toBe('见 <这一节>。')
    expect(read('![[', ['图'], ']]')).toBe('<图>')
  })

  it('does the same for the other links on the line, and leaves the rest alone', () => {
    expect(read('[[甲]] 和 [[', ['乙'], ']]，还有 [[丙|别名]]')).toBe('甲 和 <乙>，还有 别名')
    expect(read('[text](', ['a.md'], ') and [x]')).toBe('[text](<a.md>) and [x]')
  })
})

describe('headingAt', () => {
  const headings = [2, 10, 30].map((line) => ({ line, heading: {} as HeadingRef }))
  it('is the last heading at or above the line', () => {
    expect([undefined, 0, 2, 9, 10, 99].map((at) => headingAt(headings, at))).toEqual([-1, -1, 0, 0, 1, 2])
  })
})
