import type { CliRuntimeId } from './types.ts'

/**
 * Static "does this runtime support X" answers, consumed only for UI
 * visibility and entry guards. Process differences must stay inside each
 * runtime implementation — never branch behavior on these fields.
 *
 * Fields are inducted from the guards they replace; do not add a field
 * ahead of an actual guard that needs it.
 */
export type ChatRuntimeCapabilities = Readonly<{
  /** Ask mode: looks things up, changes nothing. */
  supportsAskMode: boolean
  /** Shift+Tab plan-mode shortcut and plan/agent mode switching. */
  supportsPlanMode: boolean
  /** Shows the YOLO auto-approval toggle for this runtime. */
  showsYoloToggle: boolean
  /** Needs `warmConversationRuntime` before first use (codex only). */
  needsWarmup: boolean
  /** Loads provider-native skills into the skills picker. */
  hasNativeSkills: boolean
  /** Has a native MCP server status panel. */
  hasNativeMcpPanel: boolean
  /** Has a plugin manager surface (claude-code only). */
  hasPluginManagement: boolean
  /** Supports rewriting an already-sent user turn. */
  supportsMessageRewrite: boolean
  /**
   * Shows the `/` compact-context command. Hermes supports it through its
   * `/compress` slash command, sent as a plain ACP prompt (see
   * `AcpAgentProfile.compactCommand`); other ACP agents get it only once
   * their own profile supplies a compact command.
   */
  supportsContextCompaction: boolean
  /** Subagent transcripts can be watched live, not just read once. */
  supportsSubagentWatch: boolean
  /** Main input accepts image attachments for this runtime. */
  supportsImageAttachments: boolean
}>

export const RUNTIME_CAPABILITIES: Record<CliRuntimeId, ChatRuntimeCapabilities> = {
  topos: {
    supportsAskMode: true,
    supportsPlanMode: false,
    showsYoloToggle: true,
    needsWarmup: false,
    hasNativeSkills: true,
    hasNativeMcpPanel: true,
    hasPluginManagement: false,
    supportsMessageRewrite: true,
    supportsContextCompaction: true,
    supportsSubagentWatch: false,
    supportsImageAttachments: true,
  },
  'claude-code': {
    supportsAskMode: false,
    supportsPlanMode: true,
    showsYoloToggle: true,
    needsWarmup: false,
    hasNativeSkills: true,
    hasNativeMcpPanel: true,
    hasPluginManagement: true,
    supportsMessageRewrite: true,
    supportsContextCompaction: true,
    supportsSubagentWatch: false,
    supportsImageAttachments: true,
  },
  codex: {
    supportsAskMode: false,
    supportsPlanMode: false,
    showsYoloToggle: true,
    needsWarmup: true,
    hasNativeSkills: true,
    hasNativeMcpPanel: true,
    hasPluginManagement: false,
    supportsMessageRewrite: true,
    supportsContextCompaction: true,
    supportsSubagentWatch: true,
    supportsImageAttachments: true,
  },
  hermes: {
    supportsAskMode: false,
    supportsPlanMode: false,
    showsYoloToggle: true,
    needsWarmup: false,
    hasNativeSkills: false,
    hasNativeMcpPanel: false,
    hasPluginManagement: false,
    supportsMessageRewrite: false,
    supportsContextCompaction: true,
    supportsSubagentWatch: false,
    supportsImageAttachments: true,
  },
  pi: {
    supportsAskMode: false,
    supportsPlanMode: false,
    showsYoloToggle: true,
    needsWarmup: false,
    hasNativeSkills: false,
    hasNativeMcpPanel: false,
    hasPluginManagement: false,
    supportsMessageRewrite: true,
    supportsContextCompaction: true,
    supportsSubagentWatch: false,
    supportsImageAttachments: true,
  },
  // oh-my-pi is a hard fork of pi speaking the same RPC protocol, so it
  // exposes exactly the same product surface — kept field-for-field identical
  // to `pi` above rather than guessing at extra capabilities.
  omp: {
    supportsAskMode: false,
    supportsPlanMode: false,
    showsYoloToggle: true,
    needsWarmup: false,
    hasNativeSkills: false,
    hasNativeMcpPanel: false,
    hasPluginManagement: false,
    supportsMessageRewrite: true,
    supportsContextCompaction: true,
    supportsSubagentWatch: false,
    supportsImageAttachments: true,
  },
  // CodeBuddy Code speaks ACP with the fullest capability set of any agent
  // behind `AcpCliRuntime` so far: it advertises `loadSession`, image
  // prompts, and permission policies as ACP session modes — including a
  // `plan` one, which is why this is the first ACP runtime with plan mode
  // turned on. Rewrite stays off because ACP has no call for it, and the MCP
  // panel stays off because the generic ACP runtime has no status call for
  // it. Native skills are on: CodeBuddy marks which advertised commands are
  // skills (`isSkillCommand` in its profile).
  codebuddy: {
    supportsAskMode: false,
    supportsPlanMode: true,
    showsYoloToggle: true,
    needsWarmup: false,
    hasNativeSkills: true,
    hasNativeMcpPanel: false,
    hasPluginManagement: false,
    supportsMessageRewrite: false,
    supportsContextCompaction: true,
    supportsSubagentWatch: false,
    // Same reasoning as pi/claude-code: these two gate the *topos-agent-native*
    // model and reasoning pickers, which would conflict with CodeBuddy's own
    // model list. The CLI model picker still renders via CliRuntimeControls,
    // fed by whatever models the agent reports on `session/new`.
    supportsImageAttachments: true,
  },
  grok: {
    supportsAskMode: false,
    supportsPlanMode: false,
    showsYoloToggle: false,
    needsWarmup: false,
    hasNativeSkills: false,
    hasNativeMcpPanel: false,
    hasPluginManagement: false,
    supportsMessageRewrite: false,
    supportsContextCompaction: false,
    supportsSubagentWatch: false,
    supportsImageAttachments: false,
  },
  // The Antigravity CLI matches CodeBuddy's ACP surface — `loadSession`,
  // image prompts, a `plan` session mode, `/compact`, and native skills
  // (offered together with its own workflow commands, which it does not
  // tell apart — see its profile).
  antigravity: {
    supportsAskMode: false,
    supportsPlanMode: true,
    showsYoloToggle: true,
    needsWarmup: false,
    hasNativeSkills: true,
    hasNativeMcpPanel: false,
    hasPluginManagement: false,
    supportsMessageRewrite: false,
    supportsContextCompaction: true,
    supportsSubagentWatch: false,
    supportsImageAttachments: true,
  },
  // OpenCode's ACP server has the same surface as Antigravity's: session
  // loading, image prompts, a `plan` mode, `/compact`, and skills listed
  // together with its own commands. It declares model, mode and reasoning
  // level as ACP config options.
  opencode: {
    supportsAskMode: false,
    supportsPlanMode: true,
    showsYoloToggle: true,
    needsWarmup: false,
    hasNativeSkills: true,
    hasNativeMcpPanel: false,
    hasPluginManagement: false,
    supportsMessageRewrite: false,
    supportsContextCompaction: true,
    supportsSubagentWatch: false,
    supportsImageAttachments: true,
  },
}
