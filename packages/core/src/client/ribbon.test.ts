import { describe, expect, it } from 'vitest'
import { arrange, mergeOrder, readRibbon } from './ribbon.ts'

describe('the ribbon', () => {
  it('is shown unless turned off, and ignores what is not a list of ids', () => {
    expect(readRibbon({})).toEqual({ shown: true, order: [], hidden: [] })
    expect(readRibbon({ shown: false, order: 'a', hidden: ['b', 3] })).toEqual({ shown: false, order: [], hidden: ['b'] })
  })

  it('puts actions the person never placed after the others', () => {
    expect(arrange(['a', 'b', 'c'], ['c', 'gone', 'a'])).toEqual(['c', 'a', 'b'])
  })

  it('keeps the places of actions that are not there now', () => {
    expect(mergeOrder(['a', 'off', 'b'], ['b', 'a', 'new'])).toEqual(['b', 'off', 'a', 'new'])
  })
})
