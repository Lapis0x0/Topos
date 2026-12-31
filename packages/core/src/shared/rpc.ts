import { decode as decodeMsgpack, encode as encodeMsgpack } from '@msgpack/msgpack'
import type { FileSystemApi, FsChange } from './fs.ts'
import type { LinkResolverApi } from './links.ts'
import type { MetadataApi } from './metadata.ts'
import type { PendingEditsApi } from './pending-edits.ts'
import type { VaultOperationsApi } from './vault-ops.ts'
import type { ToposErrorCode } from './errors.ts'

/** What the client shows about the vault itself. */
export interface VaultInfoApi {
  /** The vault's name: its folder's. */
  name(): string | Promise<string>
}

/**
 * Services the host exposes to clients, by name. Packages add their own with
 * declaration merging; the host registers an implementation with
 * `ctx.rpc.expose(name, impl)` and the client calls it through
 * `ctx.remote.service(name)`.
 */
export interface RemoteServices {
  fs: FileSystemApi
  links: LinkResolverApi
  metadata: MetadataApi
  pendingEdits: PendingEditsApi
  vault: VaultOperationsApi
  vaultInfo: VaultInfoApi
}

/** Events the host pushes to subscribed clients, by topic. Extended the same way. */
export interface RemoteEvents {
  'fs/changed': FsChange[]
  /** Paths whose metadata changed (or was removed). */
  'metadata/changed': string[]
  /** Files whose pending changes are others now (see `PendingEditsApi`): their text before, null when none are pending. */
  'pending-edits/changed': Record<string, string | null>
}

/** The client-side shape of a remote service: every method returns a promise. */
export type Remote<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<Awaited<R>> : never
}

/** Messages from the client to the host. */
export type ClientMessage =
  | { t: 'call'; id: number; service: string; method: string; args: unknown[] }
  | { t: 'subscribe'; topic: string }
  | { t: 'unsubscribe'; topic: string }

/** Messages from the host to the client. */
export type HostMessage =
  | { t: 'result'; id: number; ok: true; value: unknown }
  | { t: 'result'; id: number; ok: false; error: { code: ToposErrorCode; message: string } }
  | { t: 'event'; topic: string; payload: unknown }

/** WebSocket close code the host uses when the token is wrong. */
export const CLOSE_UNAUTHORIZED = 4401

/** Path of the RPC WebSocket endpoint. */
export const RPC_PATH = '/rpc'

/** Path prefix under which the host serves vault files over HTTP (for images and other embeds). */
export const FILES_PATH = '/files/'

/**
 * Encode a message with MessagePack. `Uint8Array` values travel as binary,
 * byte for byte, which Markdown fidelity depends on; `undefined` object
 * members are dropped.
 */
export function encodeMessage(message: ClientMessage | HostMessage): Uint8Array<ArrayBuffer> {
  return encodeMsgpack(message, { ignoreUndefined: true }) as Uint8Array<ArrayBuffer>
}

/** Decode a message encoded by `encodeMessage`. */
export function decodeMessage<T extends ClientMessage | HostMessage>(data: ArrayBuffer | Uint8Array): T {
  return decodeMsgpack(data instanceof Uint8Array ? data : new Uint8Array(data)) as T
}
