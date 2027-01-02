import type { Context } from '@topos/cordis'
import type { Reasoning } from '@topos/models/client'
import type { SelectionAction } from './selection/actions.ts'
import type { Preset } from './quick-ask/presets.ts'

/** The vault configuration namespace of everything here, `.topos/config/writing.json`. */
export const WRITING_CONFIG = 'writing'

/** What starts a completion by itself when the text before the caret ends in it. */
export interface Trigger {
  id: string
  type: 'string' | 'regex'
  pattern: string
  enabled: boolean
  /** Whether an accepted completion goes after what matched, or takes its place. */
  acceptMode: 'insert' | 'replace'
  description?: string
}

export type CompletionLength = 'short' | 'medium' | 'long'

export interface WritingConfig {
  completionEnabled: boolean
  completionReasoning: Reasoning
  completionLength: CompletionLength
  completionConstraints: string
  /** How much of the note goes along, in characters: four fifths from before the caret. */
  completionContext: number
  completionTimeoutMs: number
  triggers: readonly Trigger[]
  triggerDelayMs: number
  idleEnabled: boolean
  idleDelayMs: number
  idleCooldownMs: number

  selectionEnabled: boolean
  /** Undefined until the person changes them: then the built-in ones, in the interface's language. */
  selectionActions?: readonly SelectionAction[]

  quickAskEnabled: boolean
  quickAskTrigger: string
  quickAskMode: 'ask' | 'agent' | 'agent-yolo' | 'continue'
  /** Undefined for the default one. */
  quickAskAssistant?: string
  quickAskAutoDock: boolean
  quickAskContextBefore: number
  quickAskContextAfter: number
  /** Undefined until the person changes them, as with `selectionActions`. */
  presets?: readonly Preset[]
}

const trigger = (id: string, type: Trigger['type'], pattern: string): Trigger => ({
  id,
  type,
  pattern,
  enabled: false,
  acceptMode: 'insert',
})

export const DEFAULT_TRIGGERS: readonly Trigger[] = [
  trigger('comma', 'string', ', '),
  trigger('chinese-comma', 'string', '，'),
  trigger('colon', 'string', ': '),
  trigger('chinese-colon', 'string', '：'),
  trigger('newline', 'regex', '\\n$'),
  trigger('list-item', 'regex', '(?:^|\\n)[-*+]\\s$'),
]

export const DEFAULT_CONFIG: WritingConfig = {
  completionEnabled: true,
  completionReasoning: 'off',
  completionLength: 'medium',
  completionConstraints: '',
  completionContext: 4000,
  completionTimeoutMs: 12_000,
  triggers: DEFAULT_TRIGGERS,
  triggerDelayMs: 3000,
  idleEnabled: false,
  idleDelayMs: 3000,
  idleCooldownMs: 15_000,
  selectionEnabled: true,
  quickAskEnabled: true,
  quickAskTrigger: '@',
  quickAskMode: 'ask',
  quickAskAutoDock: true,
  quickAskContextBefore: 5000,
  quickAskContextAfter: 2000,
}

export const readConfig = (ctx: Context): WritingConfig => ctx.config.get(WRITING_CONFIG, DEFAULT_CONFIG)

export const updateConfig = (ctx: Context, patch: Partial<WritingConfig>): Promise<void> =>
  ctx.config.update(WRITING_CONFIG, patch as Record<string, unknown>)
