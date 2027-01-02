import type {} from '@topos/core/shared'
import type { ModelInput, ModelRef } from './config.ts'
import type { ModelErrorCode, TextRequest } from './service.ts'

/** How a call ended, as a value: why a model failed must survive the way to the client. */
export type Outcome<T = null> = { ok: true; value: T } | { ok: false; code: ModelErrorCode; message: string; status?: number }

/** What a client may know of a provider's secrets: that they are there. */
export interface SecretsInfo {
  key: boolean
  /** The names of the headers sent along. */
  headers: string[]
}

export interface SecretsChange {
  /** The address the secrets are for. They are never sent to another host. */
  baseUrl: string
  /** Left out to keep the one there is; empty to forget it. */
  key?: string
  /** All headers; one without a value keeps the value it has. */
  headers: { name: string; value?: string }[]
}

/** What is known of a model before it is asked anything. */
export interface KnownModel {
  reasoning?: boolean
  input?: ModelInput[]
  contextWindow?: number
}

/** What the host does for clients about models (`models` of `ctx.rpc`). */
export interface ModelsRemoteApi {
  /**
   * Ask a model; the pieces go to the topic `models/stream/<id>` and the call
   * returns when the answer ends. It stops when nobody listens to the topic.
   */
  run(id: string, request: Omit<TextRequest, 'signal'>): Promise<Outcome>
  /** How long a model takes to begin an answer, in milliseconds. Stops like `run`. */
  test(id: string, model: ModelRef): Promise<Outcome<number>>

  secrets(providerId: string): Promise<SecretsInfo>
  setSecrets(providerId: string, change: SecretsChange): Promise<void>
  forgetSecrets(providerId: string): Promise<void>

  /** The names of the models a provider offers: what it says itself, else what is known of it, with why it did not say. */
  available(providerId: string, kind: 'chat' | 'embedding'): Promise<{ models: string[]; error?: string }>
  describe(providerId: string, models: readonly string[]): Promise<KnownModel[]>
  /** The length of the vectors of an embedding model. Stops like `run`. */
  dimension(id: string, model: ModelRef): Promise<Outcome<number>>
}

export type ModelsEvents = Record<`models/stream/${string}`, string>

declare module '@topos/core/shared' {
  interface RemoteServices {
    models: ModelsRemoteApi
  }
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- merged into the interface core declares
  interface RemoteEvents extends ModelsEvents {}
}
