import { describe, it, expect } from 'vitest'
import { type ParsedTagContent, parseTagContents } from './parse-tag-content.ts'

describe('parseTagContents', () => {
  it('should handle input without think elements', () => {
    const input = 'Just a regular string without any think elements.'

    const expected: ParsedTagContent[] = [{ type: 'string', content: input }]

    const result = parseTagContents(input)
    expect(result).toEqual(expected)
  })

  it('should parse a string with think elements', () => {
    const input = `Start
<think>Thinking...</think>
End`
    const expected: ParsedTagContent[] = [
      { type: 'string', content: 'Start' },
      { type: 'think', content: 'Thinking...' },
      { type: 'string', content: 'End' },
    ]

    const result = parseTagContents(input)
    expect(result).toEqual(expected)
  })

  it('should handle unfinished think with only opening tag', () => {
    const input = `Start
<think>Thinking...
Some text after without closing tag`
    const expected: ParsedTagContent[] = [
      { type: 'string', content: 'Start' },
      {
        type: 'think',
        content: 'Thinking...\nSome text after without closing tag',
      },
    ]

    const result = parseTagContents(input)
    expect(result).toEqual(expected)
  })

  it('should handle multiple think elements', () => {
    const input = `Start
<think>First thought</think>
Some text after
<think>Second thought</think>
End`
    const expected: ParsedTagContent[] = [
      { type: 'string', content: 'Start' },
      { type: 'think', content: 'First thought' },
      { type: 'string', content: 'Some text after' },
      { type: 'think', content: 'Second thought' },
      { type: 'string', content: 'End' },
    ]

    const result = parseTagContents(input)
    expect(result).toEqual(expected)
  })
})
