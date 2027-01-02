/** How an assistant takes a skill: in every request, or read when it is needed. */
export type SkillLoadMode = 'always' | 'lazy'

export interface AssistantIcon {
  type: 'icon' | 'emoji'
  value: string
}

/** One assistant of the agent that comes with Topos. What is left out is as in `DEFAULT_ASSISTANT`. */
export interface Assistant {
  id: string
  name: string
  description?: string
  icon?: AssistantIcon
  systemPrompt: string
  /** `<provider>/<model>`; the default chat model when left out. */
  modelId?: string
  /** What it does without: ids of `BUILTIN_TOOLS`, names of the app's own tools, or `mcp__<server>__<tool>`. */
  disabledTools?: string[]
  skills?: Record<string, { enabled?: boolean; loadMode?: SkillLoadMode }>
  /** Tell it which note or whiteboard is open. */
  includeCurrentFile?: boolean
  /** Tell it the time with every message. */
  includeTime?: boolean
  /** Read `AGENTS.md` and `CLAUDE.md` in the vault's root. */
  projectInstructions?: boolean
}

/** What the agent that comes with Topos is set to, in `.topos/config/assistants.json`. Keys are kept elsewhere, on the host. */
export interface AssistantSettings {
  assistants: Assistant[]
  /** Off for every assistant. */
  disabledTools: string[]
  disabledSkills: string[]
  compaction: CompactionSettings
}

export interface CompactionSettings {
  enabled: boolean
  /** How full the context window gets before older messages are summarized, 0 to 1. */
  threshold: number
}

export const ASSISTANTS_CONFIG = 'assistants'

/** The one that is always there. A session of it has no profile, as the other CLIs' sessions have none. */
export const DEFAULT_ASSISTANT_ID = 'default'

export const DEFAULT_ASSISTANT: Assistant = { id: DEFAULT_ASSISTANT_ID, name: 'Topos', systemPrompt: '' }

export const DEFAULT_ASSISTANT_SETTINGS: AssistantSettings = {
  assistants: [DEFAULT_ASSISTANT],
  disabledTools: [],
  disabledSkills: [],
  compaction: { enabled: true, threshold: 0.8 },
}

export const findAssistant = ({ assistants }: AssistantSettings, id: string | undefined): Assistant =>
  assistants.find((assistant) => assistant.id === (id ?? DEFAULT_ASSISTANT_ID)) ??
  assistants.find((assistant) => assistant.id === DEFAULT_ASSISTANT_ID) ??
  DEFAULT_ASSISTANT
