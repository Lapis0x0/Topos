import type { ClientIdentity } from '@earendil-works/pi-ai'

/** What the providers are told is calling: Topos, and nothing of pi, this machine or its person. */
export const IDENTITY: ClientIdentity = { userAgent: { custom: 'Topos' }, attribution: null, client: '' }
