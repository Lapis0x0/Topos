import { describe, expect, it } from 'vitest'
import { PREVIEW_LENGTH, summarizeNote } from './summary.ts'

describe('note summaries', () => {
  it('counts CJK characters one each and other words one each', () => {
    expect(summarizeNote('间隔重复 works well').words).toBe(6)
    expect(summarizeNote('# 标题\n\nIt’s a well-known effect.').words).toBe(2 + 4)
  })

  it('leaves frontmatter and code out of the count', () => {
    expect(summarizeNote('---\ntags: [a, b]\n---\n记忆\n\n```ts\nconst x = 1\n```\n').words).toBe(2)
  })

  it('previews the first paragraph of prose, skipping headings, tag lines and callouts', () => {
    const note = [
      '# 间隔重复',
      '',
      '#学习方法 #记忆',
      '',
      '> [!tip] 节奏',
      '',
      '把**复习**安排在快要忘记的时刻：',
      '它和 [[主动回忆]] 是一对。',
      '',
      '第二段',
    ].join('\n')
    expect(summarizeNote(note).preview).toBe('把复习安排在快要忘记的时刻： 它和 主动回忆 是一对。')
  })

  it('shows what links display, not their syntax', () => {
    expect(summarizeNote('See [[a/b.md#Heading|the part]], [site](https://x.y) and ==this==.').preview).toBe('See the part, site and this.')
    expect(summarizeNote('参考 [[FSRS 算法]]').preview).toBe('参考 FSRS 算法')
  })

  it('cuts long previews with an ellipsis', () => {
    const preview = summarizeNote('字'.repeat(400)).preview
    expect(preview).toHaveLength(PREVIEW_LENGTH)
    expect(preview.endsWith('…')).toBe(true)
  })

  it('previews list items without their markers', () => {
    expect(summarizeNote('- [x] 每章读完，改写成问答卡片').preview).toBe('每章读完，改写成问答卡片')
  })
})
