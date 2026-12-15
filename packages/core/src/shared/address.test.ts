import { describe, expect, it } from 'vitest'
import {
  addressName,
  addressWithin,
  folderAddress,
  normalizeAddress,
  parentAddress,
  parseAddress,
  renameInAddress,
  toposAddress,
} from './address.ts'
import { patternScore, patternsOverlap, type AddressPattern } from './address-pattern.ts'
import { isToposError } from './errors.ts'

describe('addresses', () => {
  it('reads files, headings, blocks and folders the way Obsidian links write them', () => {
    expect(parseAddress('学习/间隔重复.md')).toEqual({ scheme: 'path', path: '学习/间隔重复.md', folder: false })
    expect(parseAddress('学习/间隔重复.md#为什么有效')).toMatchObject({ path: '学习/间隔重复.md', fragment: '为什么有效' })
    expect(parseAddress('学习/间隔重复.md#^abc123')).toMatchObject({ path: '学习/间隔重复.md', fragment: '^abc123' })
    expect(parseAddress('学习/')).toEqual({ scheme: 'path', path: '学习', folder: true })
    expect(parseAddress('/')).toEqual({ scheme: 'path', path: '', folder: true })
  })

  it('normalizes paths, so equal places have equal addresses', () => {
    expect(normalizeAddress('./学习//间隔重复.md')).toBe('学习/间隔重复.md')
    expect(normalizeAddress('a\\b/')).toBe('a/b/')
    expect(folderAddress('')).toBe('/')
    expect(folderAddress('学习')).toBe('学习/')
  })

  it('reads topos: addresses with a type, a path and parameters', () => {
    expect(parseAddress('topos:settings/markdown')).toEqual({ scheme: 'topos', type: 'settings', path: 'markdown', params: {} })
    expect(parseAddress('topos:search?q=复习')).toEqual({ scheme: 'topos', type: 'search', path: '', params: { q: '复习' } })
  })

  it('writes topos: addresses canonically: sorted parameters, Chinese as typed, only delimiters encoded', () => {
    expect(toposAddress('search', '', { q: '复习', case: '1' })).toBe('topos:search?case=1&q=复习')
    expect(normalizeAddress('topos:search?q=复习&case=1')).toBe('topos:search?case=1&q=复习')
    const of = '学习/间隔重复.md#为什么有效'
    const backlinks = toposAddress('backlinks', '', { of })
    expect(backlinks).toBe('topos:backlinks?of=学习/间隔重复.md%23为什么有效')
    expect(parseAddress(backlinks)).toMatchObject({ params: { of } })
    expect(parseAddress(toposAddress('search', '', { q: 'a&b=c?d%' }))).toMatchObject({ params: { q: 'a&b=c?d%' } })
  })

  it('keeps a lone percent sign a person typed', () => {
    expect(parseAddress('topos:search?q=100%')).toMatchObject({ params: { q: '100%' } })
  })

  it('rejects what is not an address', () => {
    for (const bad of ['', '../outside.md', '/absolute.md', 'C:/x.md', 'a.md#', 'a/#h', 'topos:', 'topos:Bad', 'topos:x#y', 'topos:x?=v']) {
      let error: unknown
      try {
        parseAddress(bad)
      } catch (caught) {
        error = caught
      }
      expect(isToposError(error, 'INVALID_ADDRESS'), bad).toBe(true)
    }
  })

  it('knows where each address sits', () => {
    expect(parentAddress(parseAddress('学习/间隔重复.md#为什么有效'))).toBe('学习/间隔重复.md')
    expect(parentAddress(parseAddress('学习/间隔重复.md'))).toBe('学习/')
    expect(parentAddress(parseAddress('欢迎.md'))).toBe('/')
    expect(parentAddress(parseAddress('学习/'))).toBe('/')
    expect(parentAddress(parseAddress('/'))).toBeUndefined()
    expect(parentAddress(parseAddress('topos:search'))).toBeUndefined()
  })

  it('keeps what follows # as it is, for the file type to read', () => {
    expect(parseAddress('a.md#^')).toMatchObject({ fragment: '^' })
    expect(normalizeAddress('a.board#node-7')).toBe('a.board#node-7')
  })

  it('names an address by its last part', () => {
    expect(addressName(parseAddress('学习/间隔重复.md'))).toBe('间隔重复.md')
    expect(addressName(parseAddress('学习/间隔重复.md#为什么有效'))).toBe('为什么有效')
    expect(addressName(parseAddress('a.md#^x1'))).toBe('^x1')
    expect(addressName(parseAddress('topos:search'))).toBe('search')
  })

  it('follows a rename into files, folders, headings and subjects', () => {
    expect(renameInAddress('学习/间隔重复.md#为什么', '学习', '笔记/学习')).toBe('笔记/学习/间隔重复.md#为什么')
    expect(renameInAddress('学习/', '学习', '复习')).toBe('复习/')
    expect(renameInAddress('学习/间隔重复.md', '学习/间隔重复.md', '学习/SRS.md')).toBe('学习/SRS.md')
    expect(renameInAddress('学习者.md', '学习', '复习')).toBe('学习者.md')
    expect(renameInAddress('/', '学习', '复习')).toBe('/')
    expect(renameInAddress('topos:backlinks?of=学习/a.md', '学习', '复习')).toBe('topos:backlinks?of=复习/a.md')
    expect(renameInAddress('topos:search?q=学习', '学习', '复习')).toBe('topos:search?q=学习')
    // a type may declare more parameters, and its path, as holding addresses
    const params = (type: string) => (type === 'diff' ? ['of', 'a', 'b'] : type === 'git' ? ['path'] : ['of'])
    expect(renameInAddress('topos:diff?a=学习/x.md&b=阅读/y.md', '学习', '复习', params)).toBe('topos:diff?a=复习/x.md&b=阅读/y.md')
    expect(renameInAddress('topos:git/学习/x.md', '学习', '复习', params)).toBe('topos:git/复习/x.md')
  })

  it('knows what lies inside a vault path', () => {
    expect(addressWithin('学习/a.md#h', '学习')).toBe(true)
    expect(addressWithin('学习/', '学习')).toBe(true)
    expect(addressWithin('/', '学习')).toBe(false)
    expect(addressWithin('topos:backlinks?of=学习/a.md', '学习')).toBe(false)
  })
})

describe('address patterns', () => {
  const score = (pattern: AddressPattern, address: string) => patternScore(pattern, parseAddress(address))

  it('narrows topos: types by a path prefix, deeper prefixes counting as narrower', () => {
    expect(score({ topos: 'settings', path: 'markdown' }, 'topos:settings/markdown')).toBeGreaterThan(
      score({ topos: 'settings' }, 'topos:settings/markdown'),
    )
    expect(score({ topos: 'settings', path: 'markdown' }, 'topos:settings/markdown/editor')).toBeGreaterThan(0)
    expect(score({ topos: 'settings', path: 'markdown' }, 'topos:settings/markdownish')).toBe(0)
    expect(score({ topos: 'settings', path: 'markdown/editor' }, 'topos:settings/markdown/editor')).toBeGreaterThan(
      score({ topos: 'settings', path: 'markdown' }, 'topos:settings/markdown/editor'),
    )
  })

  it('lets a test narrow a pattern further, or rule an address out', () => {
    const excalidraw: AddressPattern = { file: ['md'], test: (a) => a.scheme === 'path' && a.path.endsWith('.excalidraw.md') }
    expect(score(excalidraw, 'b.excalidraw.md')).toBeGreaterThan(score({ file: ['md'] }, 'b.excalidraw.md'))
    expect(score(excalidraw, 'note.md')).toBe(0)
  })

  it('knows when two patterns could match one address', () => {
    expect(patternsOverlap({ topos: 'settings', path: 'markdown' }, { topos: 'settings' })).toBe(true)
    expect(patternsOverlap({ topos: 'settings', path: 'markdown' }, { topos: 'settings', path: 'general' })).toBe(false)
    expect(patternsOverlap({ file: ['md'] }, { file: ['board'] })).toBe(false)
    expect(patternsOverlap({ file: '*' }, { folder: true })).toBe(false)
  })
})
