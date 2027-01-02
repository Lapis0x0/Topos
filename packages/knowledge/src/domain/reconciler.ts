/** A chunk that should be in the index for a file as it is now. */
export interface DesiredChunk {
  content: string
  /** Of `content`: what decides whether a vector can be reused. */
  contentHash: string
  startLine: number
  endLine: number
  page?: number
}

export interface ReconcilePlan {
  /** Chunks whose content has no vector yet, each content once. */
  toEmbed: DesiredChunk[]
  /** Chunks that reuse a stored vector. */
  reusedCount: number
}

/**
 * Which chunks need embedding. A vector belongs to the content, not to a place:
 * lines moved by an edit above them, or a file renamed, cost nothing.
 */
export function planReconcile(desired: readonly DesiredChunk[], known: { has(hash: string): boolean }): ReconcilePlan {
  const toEmbed = new Map<string, DesiredChunk>()
  let reusedCount = 0
  for (const chunk of desired) {
    if (known.has(chunk.contentHash)) reusedCount++
    else toEmbed.set(chunk.contentHash, chunk)
  }
  return { toEmbed: [...toEmbed.values()], reusedCount }
}
