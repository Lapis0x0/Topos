import { describe, expect, it } from 'vitest'
import { withDraft } from './useComposedDrafts.ts'
import { newInputMessage } from './useChatInput.ts'
import { editorStateToPlainText } from './chat-input/utils/editor-state-to-plain-text.ts'

const textOf = (message: ReturnType<typeof newInputMessage>) => editorStateToPlainText(message.content)

describe('a draft another plugin hands over', () => {
  it('goes after what the person was writing', () => {
    const first = withDraft(newInputMessage(), { text: 'one\ntwo' })
    expect(textOf(first)).toBe('one\ntwo')
    const second = withDraft(first, { text: 'three' })
    expect(textOf(second)).toBe('one\ntwo\nthree')
    expect(second.id).toBe(first.id)
  })

  it('quotes the passage, once', () => {
    const selection = { path: 'Folder/Note.md', content: 'a passage', startLine: 3, endLine: 4 }
    const quoted = withDraft(withDraft(newInputMessage(), { selection }), { selection, text: 'Why?' })
    expect(quoted.mentionables).toMatchObject([
      { type: 'block', file: { path: 'Folder/Note.md' }, content: 'a passage', startLine: 3, endLine: 4, source: 'selection-pinned' },
    ])
    expect(textOf(quoted)).toBe('Why?')
  })
})
