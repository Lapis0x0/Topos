/** What a conversation is allowed to do: only look, work, or only plan. */
export type ChatMode = 'ask' | 'agent' | 'plan'

/** The values the mode selector shows. `agent-yolo` is Agent with everything approved, where that is a choice of its own. */
export type ChatModeSelectValue = ChatMode | 'agent-yolo'
/** The modes that carry a switch to approve everything. */
export type ToolChatMode = Extract<ChatMode, 'agent'>

export const isToolChatMode = (mode: ChatModeSelectValue): mode is ToolChatMode => mode === 'agent'
