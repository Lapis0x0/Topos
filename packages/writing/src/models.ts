import type { Context } from '@topos/cordis'

export type ModelSlot = 'chat' | 'title' | 'writing' | 'completion'
export interface ModelRef {
  provider: string
  model: string
}
export type Reasoning = 'off' | 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export interface TextRequest {
  model: ModelSlot | ModelRef
  system?: string
  messages: { role: 'user' | 'assistant'; content: string }[]
  reasoning?: Reasoning
  maxTokens?: number
  temperature?: number
  topP?: number
  signal?: AbortSignal
}
export interface Models {
  stream(request: TextRequest): AsyncIterable<string>
  resolve(slot: ModelSlot): ModelRef | null
}

export const modelsOf = (ctx: Context) => ctx.get('models', false) as Models | undefined
