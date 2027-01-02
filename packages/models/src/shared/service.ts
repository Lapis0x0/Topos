import { Service, type Context } from '@topos/cordis'
import type { ModelRef, ModelSlot } from './config.ts'

declare module '@topos/cordis' {
  interface Context {
    models: Models
  }
}

export const REASONING = ['off', 'auto', 'low', 'medium', 'high', 'xhigh', 'max'] as const
/** `auto` leaves it to the model. A model that cannot do without gets its lowest level for `off`; one that lacks a level, the nearest. */
export type Reasoning = (typeof REASONING)[number]

export interface TextRequest {
  /** What the person chose for a slot, or one model. */
  model: ModelSlot | ModelRef
  system?: string
  messages: readonly { role: 'user' | 'assistant'; content: string }[]
  /** Default `off`. */
  reasoning?: Reasoning
  maxTokens?: number
  temperature?: number
  topP?: number
  /** Aborting it closes the connection to the provider; the call then throws the signal's reason. */
  signal?: AbortSignal
}

/**
 * Why a request failed: no model is set up for it, the provider has no key on
 * this machine, nothing came in time, or what the provider or the network said.
 */
export type ModelErrorCode = 'no-model' | 'no-key' | 'timeout' | 'upstream'

export class ModelError extends Error {
  override name = 'ModelError'

  constructor(
    readonly code: ModelErrorCode,
    message: string,
    /** The HTTP status, when the provider answered. */
    readonly status?: number,
  ) {
    super(message)
  }
}

/**
 * The person's models (`ctx.models`), the same on the host and the client:
 * one request, one answer, without tools. Keys stay on the host.
 */
export abstract class Models extends Service {
  constructor(ctx: Context) {
    super(ctx, 'models')
  }

  /**
   * Ask once; the text comes piece by piece. Leaving the loop early or
   * aborting the signal closes the connection to the provider. Fails with `ModelError`.
   */
  abstract stream(request: TextRequest): AsyncIterable<string>

  /** The model a slot stands for now; `null` when none is set up. */
  abstract resolve(slot: ModelSlot): ModelRef | null
}
