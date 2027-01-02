import { describe, expect, it } from 'vitest'
import { planReconcile, type DesiredChunk } from './reconciler.ts'

const chunk = (contentHash: string, startLine = 1): DesiredChunk => ({
  content: contentHash,
  contentHash,
  startLine,
  endLine: startLine + 1,
})

describe('planReconcile', () => {
  it('embeds every chunk of a new file', () => {
    expect(planReconcile([chunk('a'), chunk('b', 5)], new Set()).toEmbed.map((c) => c.contentHash)).toEqual(['a', 'b'])
  })

  it('reuses a chunk whose content is stored, wherever it moved to', () => {
    const plan = planReconcile([chunk('new'), chunk('a', 10)], new Set(['a']))
    expect(plan.toEmbed.map((c) => c.contentHash)).toEqual(['new'])
    expect(plan.reusedCount).toBe(1)
  })

  it('embeds content that repeats only once', () => {
    expect(planReconcile([chunk('a'), chunk('a', 9)], new Set()).toEmbed).toHaveLength(1)
  })
})
