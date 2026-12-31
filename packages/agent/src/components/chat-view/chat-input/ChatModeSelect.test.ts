import { describe, it, expect } from 'vitest'

import { isToolChatMode } from '../../../core/agent/chat-mode.ts'

import { CLAUDE_CODE_CHAT_MODES, CODEX_CHAT_MODES, isYoloModeActive, shouldShowYoloToggle } from './ChatModeSelect.tsx'

describe('ChatModeSelect runtime options', () => {
  it('exposes the intended modes for each runtime', () => {
    expect(CLAUDE_CODE_CHAT_MODES).toEqual(['agent', 'plan'])
    expect(CODEX_CHAT_MODES).toEqual(['agent'])
  })

  it('hides the YOLO switches while Plan is active', () => {
    expect(shouldShowYoloToggle('agent')).toBe(true)
    expect(shouldShowYoloToggle('plan')).toBe(false)
  })

  it('does not present persisted YOLO state as active when the control is unavailable', () => {
    expect(isYoloModeActive(false, 'agent', true)).toBe(false)
    expect(isYoloModeActive(true, 'agent', true)).toBe(true)
    expect(isYoloModeActive(true, 'agent', false)).toBe(false)
    expect(isYoloModeActive(true, 'plan', true)).toBe(false)
  })
})

describe('isToolChatMode', () => {
  it('covers the modes that run tools, and nothing else', () => {
    expect(isToolChatMode('agent')).toBe(true)
    expect(isToolChatMode('plan')).toBe(false)
  })
})
