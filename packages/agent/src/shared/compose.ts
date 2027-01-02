/** What another plugin wants said to the agent (`ctx.agent.compose`). */
export interface ComposeDraft {
  text?: string
  /** A passage of a note, which goes along as a quotation. */
  selection?: { path: string; content: string; startLine: number; endLine: number }
  /** Send it at once. What the person was writing stays in the input box. */
  send?: boolean
  /** Not into a conversation that is going on. */
  newConversation?: boolean
}
