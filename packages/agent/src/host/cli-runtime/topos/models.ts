import type { ModelRef, ModelSlot } from '@topos/models/shared'
import type { Models as PiModels } from '@earendil-works/pi-ai'

/** What is used here of the host's `ctx.models`. */
export interface HostModels {
  /** The providers the person set up, with their keys. */
  pi: PiModels
  resolve(slot: ModelSlot): ModelRef | null
  /** Settles once the settings as they were last kept have been read. Until then the rest speaks of those before. */
  settled(): Promise<void>
  /** The chat models that are switched on, in the order of the settings. */
  chosen(): Promise<ModelRef[]>
}
