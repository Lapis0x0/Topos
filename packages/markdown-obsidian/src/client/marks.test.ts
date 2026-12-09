import { describe, expect, it } from 'vitest'
import { ensureSyntaxTree } from '@codemirror/language'
import { Context } from '@topos/cordis'
import { emptyMetadata } from '@topos/core/client'
import { createEditorState, createMarkdownParser, renderHTML, type MarkdownSyntax } from '@topos/markdown-editor'
import {
  blockIdSyntax,
  commentSyntax,
  footnoteSyntax,
  highlightSyntax,
  locateSubpath,
  markDecorations,
  tagSyntax,
  wikilinkSyntax,
} from './index.ts'

const root = new Context()
const syntaxes: MarkdownSyntax[] = [wikilinkSyntax(root), highlightSyntax, tagSyntax(root), blockIdSyntax, footnoteSyntax, commentSyntax]

/** The [name, text] of every node named in `names`. */
function nodes(text: string, names: string[]): [string, string][] {
  const found: [string, string][] = []
  createMarkdownParser(syntaxes)
    .parse(text)
    .iterate({
      enter(node) {
        if (names.includes(node.name)) found.push([node.name, text.slice(node.from, node.to)])
      },
    })
  return found
}

describe('Obsidian inline syntax', () => {
  it('parses highlights with the flanking rules of strikethrough', () => {
    expect(nodes('a ==b c== d', ['Highlight'])).toEqual([['Highlight', '==b c==']])
    expect(nodes('a == b == c', ['Highlight'])).toEqual([])
    expect(nodes('`==code==`', ['Highlight'])).toEqual([])
  })

  it('parses tags after white space, with nesting and any script, but not numbers or headings', () => {
    expect(nodes('#tag and #a/b-c and #标签 end', ['Hashtag']).map((n) => n[1])).toEqual(['#tag', '#a/b-c', '#标签'])
    expect(nodes('#123 a#b [x](#y) # Heading', ['Hashtag'])).toEqual([])
  })

  it('parses a block id only at the end of a line', () => {
    expect(nodes('Some text ^abc-1\nnext', ['BlockId'])).toEqual([['BlockId', '^abc-1']])
    expect(nodes('a ^abc b', ['BlockId'])).toEqual([])
    expect(nodes('[[note#^abc]] and ![[img.png|300]]', ['WikiLink', 'WikiEmbed'])).toEqual([
      ['WikiLink', '[[note#^abc]]'],
      ['WikiEmbed', '![[img.png|300]]'],
    ])
  })

  it('parses footnotes, even a definition that looks like a link reference, and comments', () => {
    const text = 'Text[^1] and[^note].\n\n[^1]: https://example.com\n\n[^note]: A *long* note.\n\nHidden %%secret%% here'
    expect(nodes(text, ['FootnoteRef', 'FootnoteDefinition', 'Comment', 'LinkReference'])).toEqual([
      ['FootnoteRef', '[^1]'],
      ['FootnoteRef', '[^note]'],
      ['FootnoteDefinition', '[^1]: https://example.com'],
      ['FootnoteDefinition', '[^note]: A *long* note.'],
      ['Comment', '%%secret%%'],
    ])
    const html = renderHTML(text, { syntax: syntaxes })
    expect(html).toContain('<sup class="topos-footnote-ref"><a href="#fn-1" id="fnref-1">1</a></sup>')
    expect(html).toContain(
      '<div class="topos-footnote" id="fn-note"><span class="topos-footnote-label">note.</span> A <em>long</em> note.</div>',
    )
    expect(html).not.toContain('secret')
  })

  it('renders every syntax statically', () => {
    const html = renderHTML('A ==mark== with #tag, [[Target#Part|alias]], [[Plain]] ^id\n\n![[Other]]', { syntax: syntaxes })
    expect(html).toContain('<mark>mark</mark>')
    expect(html).toContain('<a class="topos-tag" data-tag="tag">#tag</a>')
    expect(html).toContain('<a class="topos-wikilink" data-wikilink="Target#Part">alias</a>')
    expect(html).toContain('<a class="topos-wikilink" data-wikilink="Plain">Plain</a>')
    expect(html).not.toContain('^id')
    expect(html).toContain('<span class="topos-embed" data-embed="Other" data-alias=""></span>')
  })

  it('hides the == of a highlight unless the cursor is in it', () => {
    const decorate = (cursor: number) => {
      const state = createEditorState({ doc: 'x ==hi== y', docPath: '/n.md', syntax: syntaxes, selection: { anchor: cursor } })
      ensureSyntaxTree(state, state.doc.length, 5000)
      const hidden: string[] = []
      markDecorations(
        state,
        [{ from: 0, to: state.doc.length }],
        [{ node: 'Highlight', className: 'h', conceal: 'HighlightMark' }],
      ).between(0, state.doc.length, (from, to, d) => {
        if (!d.spec.class) hidden.push(state.sliceDoc(from, to))
      })
      return hidden
    }
    expect(decorate(0)).toEqual(['==', '=='])
    expect(decorate(4)).toEqual([])
  })
})

describe('link subpaths', () => {
  const text = '# A\n\nintro\n\n## B\n\nin b ^blk\n\n## C\n\nlast'
  const meta = {
    ...emptyMetadata(text),
    headings: [
      { text: 'A', level: 1, from: 0 },
      { text: 'B', level: 2, from: 12 },
      { text: 'C', level: 2, from: 29 },
    ],
    blocks: [{ id: 'blk', from: 18, to: 27 }],
  }

  it('finds a heading section up to the next heading of its level', () => {
    expect(locateSubpath(meta, 'b')).toEqual({ from: 12, to: 29, line: 4 })
    expect(text.slice(12, 29)).toBe('## B\n\nin b ^blk\n\n')
    expect(locateSubpath(meta, 'A#C')).toEqual({ from: 29, to: text.length, line: 8 })
    expect(locateSubpath(meta, 'A')!.to).toBe(text.length)
  })

  it('finds a block, and nothing for an unknown name', () => {
    expect(locateSubpath(meta, '^blk')).toEqual({ from: 18, to: 27, line: 6 })
    expect(locateSubpath(meta, '^nope')).toBeNull()
    expect(locateSubpath(meta, 'Z')).toBeNull()
  })
})
