import type { Models as PiModels } from '@earendil-works/pi-ai'

/** What is used here of `ctx.models`. */
export interface HostModels {
  /** The providers the person set up, with their keys. */
  pi: PiModels
  resolve(slot: 'chat' | 'title' | 'writing' | 'completion'): { provider: string; model: string } | null
}
