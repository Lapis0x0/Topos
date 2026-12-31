import { Readable, Writable } from 'node:stream'
import { ndJsonStream, type Stream } from '@agentclientprotocol/sdk'
import type { AcpProcessLike } from './process.ts'

/**
 * Bridges a child process's raw stdio into the ACP SDK's byte-level `Stream`
 * type (newline-delimited JSON over Web Streams — `@agentclientprotocol/sdk`
 * 1.3.0, protocol v1). Node's `Readable`/`Writable` `toWeb()` adapters do the
 * byte-stream conversion; the SDK's `ndJsonStream` does NDJSON framing on top.
 */
export const createAcpStream = (process: AcpProcessLike): Stream =>
  ndJsonStream(Writable.toWeb(process.stdin as Writable), Readable.toWeb(process.stdout as Readable) as ReadableStream<Uint8Array>)
