/** What a conversation is allowed to do: work, or only plan. */
export type ChatMode = 'agent' | 'plan'

/** The values the mode selector shows. */
export type ChatModeSelectValue = ChatMode
/** The modes that carry a switch to approve everything. */
export type ToolChatMode = Extract<ChatMode, 'agent'>

export const isToolChatMode = (mode: ChatMode): mode is ToolChatMode => mode === 'agent'
