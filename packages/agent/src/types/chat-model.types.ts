/** What a message can hold for a model. */
export type ChatModelModality = 'text' | 'vision' | 'pdf'

/** A model a CLI offers, as the chat's controls show it. */
export type ChatModel = {
  /** The CLI it belongs to. */
  providerId: string
  id: string
  model: string
  name?: string
  maxContextTokens?: number
  modalities?: ChatModelModality[]
}
