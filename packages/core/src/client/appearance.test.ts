import { describe, expect, it } from 'vitest'
import { DEFAULT_APPEARANCE, readAppearance } from './appearance.ts'

describe('readAppearance', () => {
  it('keeps what it knows and falls back for the rest', () => {
    expect(readAppearance({})).toEqual(DEFAULT_APPEARANCE)
    expect(readAppearance({ scheme: 'dark', noteSize: 18, noteWidth: 'full' })).toEqual({ scheme: 'dark', noteSize: 18, noteWidth: 'full' })
    expect(readAppearance({ scheme: 'sepia', noteSize: '18', noteWidth: 3 })).toEqual(DEFAULT_APPEARANCE)
  })
})
