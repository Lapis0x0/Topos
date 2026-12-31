import { describe, expect, it } from 'vitest'
import { getConversationDisplayTitle, isUntitledConversationTitle, titleFromMessage } from './conversationTitle.ts'

describe('conversationTitle helpers', () => {
  it('treats empty titles as untitled', () => {
    expect(isUntitledConversationTitle('')).toBe(true)
    expect(isUntitledConversationTitle('Named')).toBe(false)
    expect(getConversationDisplayTitle('', 'Fallback')).toBe('Fallback')
  })
})

describe('naming a conversation after its first message', () => {
  it('takes the first line that says something', () => {
    expect(titleFromMessage('\n  整理学习方法 \n再说')).toBe('整理学习方法')
    expect(titleFromMessage('  ')).toBe('')
  })

  it('cuts a long one to the width of a row, at a word', () => {
    expect(titleFromMessage('Summarize the meeting notes into a list')).toBe('Summarize the meeting…')
    expect(titleFromMessage('按白板的来，把我的做法改一下，语气像我平时写的')).toBe('按白板的来，把我的做法改…')
  })
})
