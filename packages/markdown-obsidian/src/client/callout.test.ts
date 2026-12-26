import { describe, expect, it } from 'vitest'
import { Text } from '@codemirror/state'
import { foldableCallouts } from './callout.ts'

const read = (text: string) =>
  foldableCallouts(Text.of(text.split('\n'))).map(({ from, to, closed }) => [text.slice(from, to), closed] as const)

describe('foldableCallouts', () => {
  it('finds the ones with a fold mark and what they hide', () => {
    expect(read('> [!note]- A\n> one\n> two\n\n> [!tip]+ B\n> three')).toEqual([
      ['\n> one\n> two', true],
      ['\n> three', false],
    ])
  })

  it('leaves out plain callouts, empty ones, code, and a mark that is not first', () => {
    expect(read('> [!note] A\n> one')).toEqual([])
    expect(read('> [!note]- alone')).toEqual([])
    expect(read('```\n> [!note]- A\n> one\n```')).toEqual([])
    expect(read('> text\n> [!note]- A\n> one')).toEqual([])
  })
})
