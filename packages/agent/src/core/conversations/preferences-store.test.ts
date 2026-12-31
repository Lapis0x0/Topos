import { describe, expect, it, vi } from 'vitest'
import type { ChatSettings } from '../../settings/settings.ts'
import { ConversationPreferencesStore } from './preferences-store.ts'
import type { ConversationEntry } from './types.ts'

function setup(entries: Partial<Record<string, Partial<ConversationEntry>>> = {}) {
  let settings: ChatSettings = { chatOptions: {} }
  const patch = vi.fn(async () => {})
  const store = new ConversationPreferencesStore({
    entry: (id) => entries[id] as ConversationEntry | undefined,
    patch,
    updateSettings: async (updater) => void (settings = updater(settings)),
  })
  return { store, patch, settings: () => settings }
}

describe('the mode of a conversation', () => {
  it('is kept with a conversation of the list, and is the default of the next ones', () => {
    const { store, patch, settings } = setup({ a: { cliModeByRuntime: { codex: 'agent' } } })
    const heard = vi.fn()
    store.subscribe('a', heard)
    store.setCliMode('a', 'claude-code', 'plan', true)
    expect(store.get('a')).toEqual({
      cliModeByRuntime: { codex: 'agent', 'claude-code': 'plan' },
      cliYoloByRuntime: { 'claude-code': true },
    })
    expect(heard).toHaveBeenCalledOnce()
    expect(patch).toHaveBeenCalledWith('a', store.get('a'))
    expect(settings().chatOptions).toEqual({
      cliChatModeByRuntime: { 'claude-code': 'plan' },
      cliAgentYoloEnabledByRuntime: { 'claude-code': true },
    })
  })

  it('waits with a new conversation until that is in the list', () => {
    const { store, patch } = setup()
    store.setCliMode('new', 'codex', 'agent', true)
    expect(patch).not.toHaveBeenCalled()
    expect(store.get('new').cliYoloByRuntime).toEqual({ codex: true })
  })
})
