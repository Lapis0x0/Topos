import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

describe('CLI runtime entry point', () => {
  it('does not statically re-export desktop-only runtime implementations', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')

    expect(source).not.toMatch(
      /export \* from '\.\/(claude|codex|conversation-controller|coordinator|model-catalog|session-index|session-service|session-index-store)'/u,
    )
  })
})
