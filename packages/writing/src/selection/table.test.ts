import { expect, it } from 'vitest'
import { tableSelection } from './table.ts'

const lines = [
  '前文',
  '| 名字 | 年份 | 国家 | 备注 |',
  '| --- | --- | --- | --- |',
  '| 甲 | 1905 | 德国 | a \\| b |',
  '| 乙 | 1915 | 瑞士 | c |',
]

it('gives the selected cells their headers and the first column', () => {
  expect(tableSelection(lines, 2, { startRow: 1, endRow: 2, startColumn: 2, endColumn: 2 })).toEqual({
    content: '| 名字 | ... | 国家 | ... |\n| --- | --- | --- | --- |\n| 甲 | ... | 德国 | ... |\n| 乙 | ... | 瑞士 | ... |',
    startLine: 4,
    endLine: 5,
  })
})

it('takes a header on its own, and a pipe inside a cell as text', () => {
  expect(tableSelection(lines, 2, { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 })).toMatchObject({ startLine: 2, endLine: 2 })
  expect(tableSelection(lines, 2, { startRow: 1, endRow: 1, startColumn: 3, endColumn: 3 })?.content).toContain('a \\| b')
})
