import { createMarkdownParser } from '@topos/markdown-editor'
import { expect, test } from 'vitest'
import { BOLD, type Inline, ITALIC, STRIKE } from './model.ts'
import { parseCard } from './parse.ts'

const editor = createMarkdownParser([])

/** What the editor shows in a style, without the marks. */
function inEditor(text: string, name: string): string {
  const mark = name === 'Strikethrough' ? 'StrikethroughMark' : 'EmphasisMark'
  let shown = ''
  editor.parse(text).iterate({
    enter: (node) => {
      if (node.name !== name) return
      const marks = node.node.getChildren(mark)
      shown += text.slice(marks[0]!.to, marks[marks.length - 1]!.from)
    },
  })
  return shown
}

/** What a card far away shows in it. */
function inCard(text: string, flag: number): string {
  const [section] = parseCard(text)
  const { block } = section!
  if (block.kind !== 'paragraph') throw new Error(`not a paragraph: ${text}`)
  return block.inlines.flatMap((run: Inline) => ('text' in run && run.flags & flag ? [run.text] : [])).join('')
}

test('marks open and close where the editor has them, whatever stands beside them', () => {
  const outside = ['', 'a', '中', '𠮷', 'カ', '한', '，', '。', '《', '》', '“', '”', '—', '…', '(', ')', '.', ' ', '～', '！']
  const inside = ['a', '中', '“', '”', '《', '》', '。', '(', ')', '.', '！']
  const wrong: string[] = []
  for (const [mark, name, flag] of [
    ['**', 'StrongEmphasis', BOLD],
    ['*', 'Emphasis', ITALIC],
    ['_', 'Emphasis', ITALIC],
    ['~~', 'Strikethrough', STRIKE],
  ] as const) {
    // whether a mark opens or closes is told by the character on each side of it
    const lines = outside.flatMap((out) =>
      inside.flatMap((within) => [
        `x ${out}${mark}${within}y${mark} z`,
        `x ${mark}y${within}${mark}${out} z`,
        `x ${out}${mark}${within}y${within}${mark}${out} z`,
      ]),
    )
    for (const text of lines) if (inEditor(text, name) !== inCard(text, flag)) wrong.push(text)
  }
  expect(wrong).toEqual([])
})
