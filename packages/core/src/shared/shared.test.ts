import { describe, expect, it } from 'vitest'
import { ToposError } from './errors.ts'
import { basename, dirname, extname, isHiddenPath, normalizeVaultPath, stem } from './paths.ts'
import { resolveLinkpath, splitLinktext } from './links.ts'
import { decodeMessage, encodeMessage } from './rpc.ts'
import { linesAround, searchFile, searchTerms } from './metadata.ts'

describe('vault paths', () => {
  it('normalizes separators, dots and empty segments', () => {
    expect(normalizeVaultPath('a//b/./c.md')).toBe('a/b/c.md')
    expect(normalizeVaultPath('a\\b.md')).toBe('a/b.md')
    expect(normalizeVaultPath('')).toBe('')
  })

  it.each(['../x', 'a/../../x', '/etc/passwd', 'C:/x', 'a\0b'])('rejects %j', (input) => {
    expect(() => normalizeVaultPath(input)).toThrow(ToposError)
  })

  it('splits names', () => {
    expect(basename('a/b.md')).toBe('b.md')
    expect(dirname('a/b.md')).toBe('a')
    expect(dirname('b.md')).toBe('')
    expect(extname('a/B.MD')).toBe('md')
    expect(extname('.gitignore')).toBe('')
    expect(stem('a/b.c.md')).toBe('b.c')
    expect(isHiddenPath('.topos/workspace/web.json')).toBe(true)
    expect(isHiddenPath('notes/a.md')).toBe(false)
  })
})

describe('Obsidian link resolution', () => {
  const files = ['Note.md', 'a/Note.md', 'a/b/Deep.md', 'b/Deep.md', 'img/cat.png', 'a/Other.md', 'Readme.txt']

  it('matches a note by name without its extension, ignoring case', () => {
    expect(resolveLinkpath('note', 'x.md', files)).toBe('Note.md')
    expect(resolveLinkpath('cat.png', 'x.md', files)).toBe('img/cat.png')
    expect(resolveLinkpath('Readme.txt', 'x.md', files)).toBe('Readme.txt')
  })

  it('prefers the full vault path when the link is one', () => {
    expect(resolveLinkpath('a/Note', 'x.md', files)).toBe('a/Note.md')
  })

  it('prefers a match in the source folder, then the shortest path', () => {
    expect(resolveLinkpath('Deep', 'a/b/x.md', files)).toBe('a/b/Deep.md')
    expect(resolveLinkpath('Deep', 'x.md', files)).toBe('b/Deep.md')
    expect(resolveLinkpath('Note', 'a/x.md', files)).toBe('a/Note.md')
    expect(resolveLinkpath('Note', 'z/x.md', files)).toBe('Note.md')
  })

  it('matches a partial path at a segment boundary only', () => {
    expect(resolveLinkpath('b/Deep', 'x.md', files)).toBe('b/Deep.md')
    expect(resolveLinkpath('eep', 'x.md', files)).toBeNull()
  })

  it('resolves ./ and ../ against the source folder', () => {
    expect(resolveLinkpath('./Other', 'a/x.md', files)).toBe('a/Other.md')
    expect(resolveLinkpath('../Note', 'a/b/x.md', files)).toBe('a/Note.md')
    expect(resolveLinkpath('../../../x', 'a/x.md', files)).toBeNull()
  })

  it('resolves an empty link to the source itself', () => {
    expect(resolveLinkpath('', 'a/Note.md', files)).toBe('a/Note.md')
  })

  it('returns null when nothing matches', () => {
    expect(resolveLinkpath('Missing', 'x.md', files)).toBeNull()
  })

  it('splits off the subpath', () => {
    expect(splitLinktext('Note#Heading')).toEqual({ linkpath: 'Note', subpath: 'Heading' })
    expect(splitLinktext('Note#^block')).toEqual({ linkpath: 'Note', subpath: '^block' })
    expect(splitLinktext('#Heading')).toEqual({ linkpath: '', subpath: 'Heading' })
  })
})

describe('RPC encoding', () => {
  it('carries bytes unchanged', () => {
    const bytes = new Uint8Array(256).map((_, i) => i)
    const message = decodeMessage<{ t: 'call'; id: number; service: string; method: string; args: unknown[] }>(
      encodeMessage({ t: 'call', id: 1, service: 'fs', method: 'write', args: ['a.bin', bytes] }),
    )
    expect(message.args[1]).toBeInstanceOf(Uint8Array)
    expect([...(message.args[1] as Uint8Array)]).toEqual([...bytes])
  })
})

describe('search', () => {
  it('splits a query into terms and quoted phrases', () => {
    expect(searchTerms('Alpha  "two words" beta')).toEqual(['alpha', 'two words', 'beta'])
    expect(searchTerms('  ')).toEqual([])
  })

  it('matches a file only when every term is in its text or path', () => {
    const text = 'first line\nThe Alpha and the beta\r\nalpha again'
    const result = searchFile('notes/Greek.md', text, ['alpha', 'greek'])!
    expect(result.nameMatch).toBe(false)
    expect(result.count).toBe(2)
    expect(result.lines).toEqual([
      { line: 1, text: 'The Alpha and the beta', ranges: [[4, 9]] },
      { line: 2, text: 'alpha again', ranges: [[0, 5]] },
    ])
    expect(searchFile('a.md', text, ['alpha', 'gamma'])).toBeNull()
  })

  it('finds the lines ranges fall on', () => {
    const text = 'one\ntwo [[x]] and [[y]]\nthree'
    expect(
      linesAround(text, [
        { from: 8, to: 11 },
        { from: 18, to: 21 },
      ]),
    ).toEqual([
      {
        line: 1,
        text: 'two [[x]] and [[y]]',
        ranges: [
          [4, 7],
          [14, 17],
        ],
      },
    ])
  })
})
