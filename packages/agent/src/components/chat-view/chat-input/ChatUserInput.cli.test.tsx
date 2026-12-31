import { describe, it, expect, vi } from 'vitest'
import type * as ReactModule from 'react'
import type * as ChatModeSelectModule from './ChatModeSelect.tsx'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('../../../contexts/app-context.tsx', () => ({
  useApp: () => ({}),
}))

vi.mock('../../../contexts/language-context.tsx', () => ({
  useLanguage: () => ({
    t: (key: string, fallback?: string) => (key === 'chat.placeholderMentionReferences' ? 'add references' : (fallback ?? key)),
  }),
}))

vi.mock('../../../contexts/settings-context.tsx', () => ({
  useSettings: () => ({
    settings: { chatOptions: { mentionDisplayMode: 'inline' } },
    updateSettings: vi.fn(),
  }),
}))

vi.mock('../hooks/useSnippetEntries.ts', () => ({
  useSnippetEntries: () => [],
}))

vi.mock('./MessageInputCore.tsx', async () => {
  const { forwardRef } = await vi.importActual<typeof ReactModule>('react')
  return {
    __esModule: true,
    default: forwardRef(
      (
        props: {
          enableSkills: boolean
          enableAttachments: boolean
          allowImageAttachments: boolean
          mentionables: unknown[]
          selectedSkills: unknown[]
        },
        _ref,
      ) => (
        <div
          data-testid="message-input-core"
          data-skills-enabled={String(props.enableSkills)}
          data-attachments-enabled={String(props.enableAttachments)}
          data-image-attachments-allowed={String(props.allowImageAttachments)}
          data-mentionable-count={props.mentionables.length}
          data-selected-skill-count={props.selectedSkills.length}
        />
      ),
    ),
  }
})

vi.mock('./ChatModeSelect.tsx', async () => ({
  ...(await vi.importActual<typeof ChatModeSelectModule>('./ChatModeSelect.tsx')),
  ChatModeSelect: ({ showYoloToggle }: { showYoloToggle?: boolean }) => (
    <span data-control="chat-mode" data-show-topos-agent-toggle={String(showYoloToggle)} />
  ),
}))

vi.mock('./FileUploadButton.tsx', () => ({
  FileUploadButton: ({ allowImages }: { allowImages?: boolean }) => (
    <button data-control="attachment" data-image-files-allowed={String(allowImages)} />
  ),
}))

vi.mock('./SubmitButton.tsx', () => ({
  SubmitButton: () => <button data-control="submit" />,
}))

vi.mock('./ChatSkillBadge.tsx', () => ({
  __esModule: true,
  default: () => <span data-control="skill-badge" />,
}))

vi.mock('./ChatQuickAccess.tsx', () => ({
  ChatQuickAccess: () => <div />,
}))

import type { ChatUserMessage } from '../../../types/chat.ts'

import ChatUserInput from './ChatUserInput.tsx'

const baseProps = {
  initialSerializedEditorState: null,
  onChange: vi.fn(),
  onSubmit: vi.fn(),
  onFocus: vi.fn(),
  setMentionables: vi.fn(),
  setSelectedSkills: vi.fn(),
}

describe('ChatUserInput CLI capabilities', () => {
  it('shows no mode control unless one is given, while retaining references, skills, and attachments', () => {
    const mentionable = {
      type: 'file',
      file: { path: 'spec.md' },
    } as ChatUserMessage['mentionables'][number]
    const html = renderToStaticMarkup(
      <ChatUserInput
        {...baseProps}
        mentionables={[mentionable]}
        selectedSkills={[{ name: 'review', description: 'Review changes', path: 'review' }]}
      />,
    )

    expect(html).not.toContain('data-control="chat-mode"')
    expect(html).toContain('data-skills-enabled="true"')
    expect(html).toContain('data-attachments-enabled="true"')
    expect(html).toContain('data-mentionable-count="1"')
    expect(html).toContain('data-selected-skill-count="1"')
    expect(html).toContain('data-control="attachment"')
  })

  it('uses the references placeholder', () => {
    const html = renderToStaticMarkup(<ChatUserInput {...baseProps} mentionables={[]} selectedSkills={[]} />)

    expect(html).toContain('add references')
  })

  it('passes through a runtime capability that hides the YOLO toggle', () => {
    const html = renderToStaticMarkup(
      <ChatUserInput
        {...baseProps}
        mentionables={[]}
        selectedSkills={[]}
        chatMode="agent"
        onChatModeChange={vi.fn()}
        showYoloToggle={false}
      />,
    )

    expect(html).toContain('data-control="chat-mode"')
    expect(html).toContain('data-show-topos-agent-toggle="false"')
  })

  it('disables image files while retaining the general attachment control', () => {
    const html = renderToStaticMarkup(<ChatUserInput {...baseProps} mentionables={[]} selectedSkills={[]} allowImageAttachments={false} />)

    expect(html).toContain('data-attachments-enabled="true"')
    expect(html).toContain('data-image-attachments-allowed="false"')
    expect(html).toContain('data-control="attachment"')
    expect(html).toContain('data-image-files-allowed="false"')
  })
})
