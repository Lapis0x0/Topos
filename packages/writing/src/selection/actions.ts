import type { Context } from '@topos/cordis'
import { composerOf } from '../agent.ts'
import { readConfig } from '../config.ts'

/** What an action does with the selection: ask about it, rewrite it in place, or put it in the chat's input, sent or not. */
export type SelectionMode = 'ask' | 'rewrite' | 'chat-input' | 'chat-send'
export const SELECTION_MODES: readonly SelectionMode[] = ['ask', 'rewrite', 'chat-input', 'chat-send']

/** An action as the person configured it. What is left out is as it was built in, in the interface's language. */
export interface SelectionAction {
  id: string
  enabled: boolean
  label?: string
  instruction?: string
  mode?: SelectionMode
  /** For a rewrite: ask for the instruction each time rather than use the one here. */
  askInstruction?: boolean
}

export interface ResolvedAction {
  id: string
  enabled: boolean
  label: string
  /** Empty for an action that asks for it. */
  instruction: string
  mode: SelectionMode
  askInstruction: boolean
  /** One of the three every vault has: it can be hidden and moved, not changed or removed. */
  fixed: boolean
}

const BUILT_IN: readonly { id: string; mode: SelectionMode; fixed?: boolean }[] = [
  { id: 'custom-rewrite', mode: 'rewrite', fixed: true },
  { id: 'custom-ask', mode: 'ask', fixed: true },
  { id: 'add-to-chat', mode: 'chat-input', fixed: true },
  { id: 'explain', mode: 'ask' },
  { id: 'suggest', mode: 'ask' },
  { id: 'translate', mode: 'ask' },
]

/** Every action in the person's order, hidden ones included. */
export function selectionActions(ctx: Context): ResolvedAction[] {
  const stored = readConfig(ctx).selectionActions ?? BUILT_IN.map(({ id }) => ({ id, enabled: true }))
  const missing = BUILT_IN.filter(({ id, fixed }) => fixed && !stored.some((action) => action.id === id)).map(({ id }) => ({
    id,
    enabled: true,
  }))
  return [...missing, ...stored].map((action: SelectionAction) => {
    const builtIn = BUILT_IN.find(({ id }) => id === action.id)
    const fixed = builtIn?.fixed ?? false
    const mode = (fixed ? undefined : action.mode) ?? builtIn?.mode ?? 'ask'
    const label = (!fixed && action.label) || (builtIn ? ctx.i18n.t(`writing.selection.action.${action.id}`) : action.id)
    return {
      id: action.id,
      enabled: action.enabled,
      label,
      instruction: fixed ? '' : action.instruction?.trim() || (mode === 'ask' ? label : ''),
      mode,
      askInstruction: mode === 'rewrite' && (fixed || (action.askInstruction ?? false)),
      fixed,
    }
  })
}

/** The ones that can be used now: the chat may be switched off, and a place that is only read cannot be rewritten. */
export function usableActions(ctx: Context, readOnly: boolean): ResolvedAction[] {
  const chat = composerOf(ctx) !== undefined
  return selectionActions(ctx).filter(
    ({ enabled, mode }) => enabled && !(readOnly && mode === 'rewrite') && (chat || (mode !== 'chat-input' && mode !== 'chat-send')),
  )
}
