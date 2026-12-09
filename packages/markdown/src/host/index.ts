import type { SyntaxNode } from '@lezer/common'
import { Service, type Context } from '@topos/cordis'
import { emptyMetadata, inspectRegistrations, type FileMetadata, type TextEdit } from '@topos/core/host'
import { createMarkdownParser, openMarkdownFile, parseProps, saveMarkdownFile, type MarkdownSyntax } from '@topos/markdown-editor'

declare module '@topos/cordis' {
  interface Context {
    markdownHost: MarkdownHostService
  }
}

/** Adds what a syntax's nodes mean to a file's metadata. */
export type MetadataHook = (node: SyntaxNode, text: string, meta: FileMetadata) => void

/** A Markdown syntax on the host: its parser, plus hooks that read its nodes into the metadata index. */
export interface HostMarkdownSyntax extends Pick<MarkdownSyntax, 'id' | 'parser'> {
  extract?: Readonly<Record<string, MetadataHook>>
}

/**
 * Markdown on the host (`ctx.markdownHost`): the syntax registry the metadata
 * extractor parses with. Syntax plugins register here on the host and with
 * `ctx.markdown` on the client, sharing the same parser.
 */
export class MarkdownHostService extends Service {
  private syntaxes: HostMarkdownSyntax[] = []

  constructor(ctx: Context) {
    super(ctx, 'markdownHost')
  }

  [inspectRegistrations]() {
    return this.syntaxes.map((s) => s.id)
  }

  /** The registered syntaxes. */
  list(): readonly HostMarkdownSyntax[] {
    return this.syntaxes
  }

  /** Add a syntax; Markdown files are re-indexed with it. Unloading the caller removes it. */
  registerSyntax(syntax: HostMarkdownSyntax): () => void {
    return this.ctx.effect(() => {
      this.syntaxes = [...this.syntaxes, syntax]
      this.ctx.emit('markdown/host-syntax-changed')
      return () => {
        this.syntaxes = this.syntaxes.filter((s) => s !== syntax)
        this.ctx.emit('markdown/host-syntax-changed')
      }
    }, `markdownHost.registerSyntax(${syntax.id})`) as () => void
  }
}

declare module '@topos/cordis' {
  interface Events {
    'markdown/host-syntax-changed'(): void
  }
}

const HEADING = /^(?:ATX|Setext)Heading([1-6])$/

/** Read a frontmatter list value: `[a, b]`, `a, b`, or YAML `- a` lines. */
function listValue(value: string): string[] {
  const trimmed = value.trim()
  const inner = trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed
  const items = inner.includes('\n') ? inner.split('\n').map((line) => line.replace(/^\s*-\s*/, '')) : inner.split(',')
  return items.map((item) => item.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
}

/** The metadata of a Markdown file, parsed with the editor's grammar plus `syntaxes`. */
export function extractMarkdown(bytes: Uint8Array, syntaxes: readonly HostMarkdownSyntax[]): FileMetadata {
  let text: string
  try {
    text = openMarkdownFile(bytes).text
  } catch {
    return emptyMetadata()
  }
  const meta = emptyMetadata(text)
  const props = parseProps(text)
  if (props) {
    meta.frontmatter = {}
    for (const prop of props.props) {
      const isList = /^\s*\[|\n\s*-/.test(prop.value) || (prop.value === '' && /^\s*-/m.test(text.slice(prop.valueTo, prop.linesTo)))
      meta.frontmatter[prop.key] = isList ? listValue(prop.value || text.slice(prop.valueTo, prop.linesTo)) : prop.value
    }
    const tags = meta.frontmatter.tags ?? meta.frontmatter.tag
    for (const tag of Array.isArray(tags) ? tags : tags ? listValue(tags) : []) {
      const clean = tag.replace(/^#/, '')
      if (clean && !meta.tags.includes(clean)) meta.tags.push(clean)
    }
  }

  const hooks = new Map<string, MetadataHook>()
  for (const syntax of syntaxes) for (const [name, hook] of Object.entries(syntax.extract ?? {})) hooks.set(name, hook)

  createMarkdownParser(syntaxes as MarkdownSyntax[])
    .parse(text)
    .iterate({
      enter(ref) {
        const node = ref.node
        const hook = hooks.get(node.name)
        if (hook) {
          hook(node, text, meta)
          return
        }
        const heading = HEADING.exec(node.name)
        if (heading) {
          const firstLine = text.slice(node.from, node.to).split('\n')[0]!
          const content = node.name.startsWith('ATX') ? firstLine.replace(/^#{1,6}\s*/, '').replace(/\s+#+\s*$/, '') : firstLine
          meta.headings.push({ text: content.trim(), level: Number(heading[1]), from: node.from })
          return
        }
        if (node.name === 'Link' || node.name === 'Image') {
          const url = node.getChild('URL')
          if (!url) return
          let from = url.from
          let to = url.to
          let target = text.slice(from, to)
          if (target.startsWith('<') && target.endsWith('>')) {
            target = target.slice(1, -1)
            from++
            to--
          }
          if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) return
          let decoded = target
          try {
            decoded = decodeURI(target)
          } catch {
            // keep it as written
          }
          meta.links.push({ kind: node.name === 'Image' ? 'image' : 'markdown', link: decoded, from, to })
        }
      },
    })
  return meta
}

/** Apply edits to a Markdown file, keeping its encoding, BOM and line endings. */
export function rewriteMarkdown(bytes: Uint8Array, edits: readonly TextEdit[]): Uint8Array {
  const file = openMarkdownFile(bytes)
  let text = file.text
  for (const edit of [...edits].sort((a, b) => b.from - a.from)) text = text.slice(0, edit.from) + edit.insert + text.slice(edit.to)
  return saveMarkdownFile(text, file)
}

/** The Markdown host side: the syntax registry and the `.md` metadata extractor. */
export function markdownHost(ctx: Context) {
  ctx.use(MarkdownHostService)
  ctx.inject(['metadata', 'markdownHost'], (ctx) => {
    ctx.metadata.registerExtractor({
      id: 'markdown',
      extensions: ['md'],
      extract: (bytes) => extractMarkdown(bytes, ctx.markdownHost.list()),
      rewrite: rewriteMarkdown,
    })
    ctx.on('markdown/host-syntax-changed', () => ctx.metadata.reindex(['md']))
  })
}
