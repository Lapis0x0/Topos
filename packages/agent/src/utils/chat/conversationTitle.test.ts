import { describe, it, expect } from 'vitest'
import { getConversationDisplayTitle, isUntitledConversationTitle } from './conversationTitle.ts'

describe('conversationTitle helpers', () => {
  it('treats empty titles as untitled', () => {
    expect(isUntitledConversationTitle('')).toBe(true)
    expect(isUntitledConversationTitle('Named')).toBe(false)
    expect(getConversationDisplayTitle('', 'Fallback')).toBe('Fallback')
  })
})
