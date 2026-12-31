import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest'
vi.mock('@lexical/react/LexicalComposerContext', () => ({
  useLexicalComposerContext: vi.fn(),
}))

vi.mock('react', () => ({
  useEffect: (effect: () => void) => effect(),
}))

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'

import { Platform } from '../../../../../platform/app.ts'

import OnEnterPlugin from './OnEnterPlugin.tsx'

type EnterHandler = (event: KeyboardEvent) => boolean

function getEnterHandler({
  onEnter = vi.fn(),
  onVaultChat,
  enterKeyCreatesNewline,
}: {
  onEnter?: Mock
  onVaultChat?: Mock
  enterKeyCreatesNewline?: boolean
} = {}): EnterHandler {
  let handler: EnterHandler | undefined
  const editor = {
    registerCommand: vi.fn((_command, callback: EnterHandler) => {
      handler = callback
      return vi.fn()
    }),
  }

  ;(useLexicalComposerContext as Mock).mockReturnValue([editor])
  OnEnterPlugin({ onEnter, onVaultChat, enterKeyCreatesNewline })

  if (!handler) {
    throw new Error('Enter handler was not registered')
  }

  return handler
}

function createEnterEvent({ shiftKey = false, ctrlKey = false, metaKey = false } = {}): {
  event: KeyboardEvent
  preventDefault: Mock
} {
  const preventDefault = vi.fn()

  return {
    event: {
      shiftKey,
      ctrlKey,
      metaKey,
      preventDefault,
      stopPropagation: vi.fn(),
    } as unknown as KeyboardEvent,
    preventDefault,
  }
}

describe('OnEnterPlugin', () => {
  beforeEach(() => {
    Platform.isMacOS = false
    Platform.isMobile = false
    vi.clearAllMocks()
  })

  it('submits a plain Enter on desktop', () => {
    const onEnter = vi.fn()
    const handler = getEnterHandler({ onEnter })
    const { event, preventDefault } = createEnterEvent()

    expect(handler(event)).toBe(true)
    expect(onEnter).toHaveBeenCalledWith(event)
    expect(preventDefault).toHaveBeenCalled()
  })

  it('lets a plain Enter create a newline on mobile', () => {
    Platform.isMobile = true
    const onEnter = vi.fn()
    const handler = getEnterHandler({ onEnter })
    const { event, preventDefault } = createEnterEvent()

    expect(handler(event)).toBe(false)
    expect(onEnter).not.toHaveBeenCalled()
    expect(preventDefault).not.toHaveBeenCalled()
  })

  it('lets a plain Enter create a newline when configured', () => {
    const onEnter = vi.fn()
    const handler = getEnterHandler({
      onEnter,
      enterKeyCreatesNewline: true,
    })
    const { event, preventDefault } = createEnterEvent()

    expect(handler(event)).toBe(false)
    expect(onEnter).not.toHaveBeenCalled()
    expect(preventDefault).not.toHaveBeenCalled()
  })

  it('submits Cmd/Ctrl + Enter when plain Enter creates a newline', () => {
    const onEnter = vi.fn()
    const handler = getEnterHandler({
      onEnter,
      enterKeyCreatesNewline: true,
    })
    const { event, preventDefault } = createEnterEvent({ ctrlKey: true })

    expect(handler(event)).toBe(true)
    expect(onEnter).toHaveBeenCalledWith(event)
    expect(preventDefault).toHaveBeenCalled()
  })
})
