import { describe, expect, it } from 'vitest'
import { DEFAULT_TRIGGERS, type Trigger } from '../config.ts'
import { escapeGenerated } from './escape.ts'
import { outdentsAt } from './outdent.ts'
import { completionSystemPrompt, splitCandidates, splitContext } from './prompt.ts'
import { matchTrigger } from './triggers.ts'

describe('what the model is asked and answers', () => {
  it('splits the context four to one', () => {
    expect(splitContext(4000)).toEqual({ before: 3200, after: 800 })
  })

  it('puts the length and the person’s constraints in the prompt', () => {
    const prompt = completionSystemPrompt('short', '使用中文')
    expect(prompt).toContain('1-2 sentences')
    expect(prompt).toContain('使用中文')
  })

  it('never shows a separator that has come only in part', () => {
    const answer = '第一种<next_suggestion/>第二种'
    for (let length = 1; length <= answer.length; length++)
      for (const text of splitCandidates(answer.slice(0, length), '')) expect('第一种第二种').toContain(text)
    expect(splitCandidates(answer, '')).toEqual(['第一种', '第二种'])
  })

  it('takes three candidates at most', () => {
    expect(splitCandidates('a<next_suggestion/>b<next_suggestion/>c<next_suggestion/>d', '')).toEqual(['a', 'b', 'c'])
  })

  it('keeps the space between two Latin words, and drops other space around a candidate', () => {
    expect(splitCandidates(' brown fox\n', 'the quick')).toEqual([' brown fox'])
    expect(splitCandidates(' brown fox', 'the quick ')).toEqual(['brown fox'])
    expect(splitCandidates('\n 你好 ', '他说')).toEqual(['你好'])
  })
})

describe('rules', () => {
  const on = (pattern: string, type: Trigger['type'] = 'string', acceptMode: Trigger['acceptMode'] = 'insert'): Trigger[] => [
    { id: 'x', type, pattern, enabled: true, acceptMode },
  ]

  it('are all off at first', () => {
    expect(matchTrigger(DEFAULT_TRIGGERS, '你好，')).toBeNull()
  })

  it('match the end of the text, spaces after it aside', () => {
    expect(matchTrigger(on('，'), '你好，')).toEqual({ replaceLength: null })
    expect(matchTrigger(on('，'), '你好， ')).toEqual({ replaceLength: null })
    expect(matchTrigger(on('，'), '你好，我')).toBeNull()
  })

  it('replace what they matched only when it ends at the caret', () => {
    expect(matchTrigger(on('\\$[^$\\n]*$', 'regex', 'replace'), '看$质能方程')).toEqual({ replaceLength: 5 })
    expect(matchTrigger(on('\\$[^$\\s]*', 'regex', 'replace'), '$x trailing')).toBeNull()
  })

  it('ignore a pattern still being written', () => {
    expect(matchTrigger(on('(', 'regex'), 'a(')).toBeNull()
  })
})

describe('Shift+Tab', () => {
  it.each(['  - ', '\t- [ ] ', '    1. ', '> \t- ', '    '])('moves %j out a level', (before) => expect(outdentsAt(before)).toBe(true))
  it.each(['', '- ', '> - ', '  - 买牛奶', '    缩进的正文', '1. '])('asks for a completion after %j', (before) =>
    expect(outdentsAt(before)).toBe(false),
  )
})

describe('an accepted text', () => {
  it('has its tags escaped, and its code left alone', () => {
    expect(escapeGenerated('用 <div> 和 `<div>` 还有 a> b')).toBe('用 \\<div\\> 和 `<div>` 还有 a\\> b')
    expect(escapeGenerated('```html\n<p>$1</p>\n```\n<p>')).toBe('```html\n<p>$1</p>\n```\n\\<p\\>')
  })
})
