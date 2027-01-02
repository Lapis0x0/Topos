import type { Context } from '@topos/cordis'
import type { IconSource } from '@topos/ui'
import { readConfig } from '../config.ts'

export type PresetCategory = 'suggestions' | 'writing' | 'thinking' | 'custom'
export const PRESET_CATEGORIES: readonly PresetCategory[] = ['suggestions', 'writing', 'thinking', 'custom']

/** A ready instruction for continuing a note. What is left out is as it was built in, in the interface's language. */
export interface Preset {
  id: string
  label?: string
  instruction?: string
  icon?: string
  category?: PresetCategory
}

export interface ResolvedPreset {
  id: string
  label: string
  instruction: string
  icon: string
  category: PresetCategory
}

/** The icons a preset can have, by the names YOLO stores them under. Lucide shapes (ISC licence) where `@topos/ui` has none. */
export const PRESET_ICONS: Readonly<Record<string, IconSource>> = {
  sparkles: 'agent',
  filetext: 'note',
  listtodo: { path: 'M4 5h5v5H4zM3 17l2 2 4-4M13 6h8M13 12h8M13 18h8' },
  workflow: {
    path: 'M5 3h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 11v4a2 2 0 0 0 2 2h4M15 13h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z',
  },
  table: { path: 'M12 3v18M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM3 9h18M3 15h18' },
  penline: 'pencil',
  lightbulb: 'hint',
  brain: {
    path: 'M12 5a3 3 0 1 0-6 .1 4 4 0 0 0-2.5 5.8 4 4 0 0 0 .6 6.6A4 4 0 1 0 12 18zM12 5a3 3 0 1 1 6 .1 4 4 0 0 1 2.5 5.8 4 4 0 0 1-.6 6.6A4 4 0 1 1 12 18z',
  },
  messagecircle: { path: 'M7.9 20A9 9 0 1 0 4 16.1L2 22z' },
  settings: 'settings',
}

const BUILT_IN: readonly { id: string; icon: string; category: PresetCategory }[] = [
  { id: 'continue', icon: 'sparkles', category: 'suggestions' },
  { id: 'summarize', icon: 'filetext', category: 'writing' },
  { id: 'todo', icon: 'listtodo', category: 'writing' },
  { id: 'flowchart', icon: 'workflow', category: 'writing' },
  { id: 'table', icon: 'table', category: 'writing' },
  { id: 'freewrite', icon: 'penline', category: 'writing' },
  { id: 'brainstorm', icon: 'lightbulb', category: 'thinking' },
  { id: 'analyze', icon: 'brain', category: 'thinking' },
  { id: 'dialogue', icon: 'messagecircle', category: 'thinking' },
]

/** The presets in the person's order, which keeps each category together. */
export function presets(ctx: Context): ResolvedPreset[] {
  const stored: readonly Preset[] = readConfig(ctx).presets ?? BUILT_IN
  const resolved = stored.map((preset): ResolvedPreset => {
    const builtIn = BUILT_IN.find(({ id }) => id === preset.id)
    const own = (part: 'label' | 'instruction') => preset[part] || (builtIn ? ctx.i18n.t(`writing.preset.${preset.id}.${part}`) : '')
    return {
      id: preset.id,
      label: own('label'),
      instruction: own('instruction'),
      icon: preset.icon ?? builtIn?.icon ?? 'sparkles',
      category: preset.category ?? builtIn?.category ?? 'custom',
    }
  })
  return PRESET_CATEGORIES.flatMap((category) => resolved.filter((preset) => preset.category === category))
}
