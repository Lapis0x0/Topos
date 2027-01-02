import type { Context } from '@topos/cordis'
import { emptyMetadata, type FileMetadata, type TextEdit } from '@topos/core/host'
import { extractMarkdown, type HostMarkdownSyntax } from '@topos/markdown/host'
import { boardText, rewriteBoardText } from '../domain/boardText.ts'

const decoder = new TextDecoder()
const encoder = new TextEncoder()

/**
 * What the index knows of a board: its text, the files its cards show, and
 * the links and tags written in its text cards.
 */
export function extractBoard(bytes: Uint8Array, syntaxes: readonly HostMarkdownSyntax[]): FileMetadata {
  const { text, parts } = boardText(decoder.decode(bytes))
  const meta = emptyMetadata(text)
  for (const { field, value, from } of parts) {
    if (field === 'file') {
      meta.links.push({ kind: 'path', link: value, from, to: from + value.length })
    } else if (field === 'text') {
      const card = extractMarkdown(encoder.encode(value), syntaxes)
      // offsets in a card with a byte order mark or other line endings would not be the file's
      if (card.text !== value) continue
      for (const link of card.links) meta.links.push({ ...link, from: link.from + from, to: link.to + from })
      for (const tag of card.tags) if (!meta.tags.includes(tag)) meta.tags.push(tag)
    }
  }
  return meta
}

export function rewriteBoard(bytes: Uint8Array, edits: readonly TextEdit[]): Uint8Array {
  return encoder.encode(rewriteBoardText(decoder.decode(bytes), edits))
}

/**
 * `.yoloboard` files in the metadata index, so that boards are searched, linked
 * from, and follow a renamed file. Part of the vault whether or not whiteboards
 * are switched on: a board left out while a note is renamed would have lost it.
 */
export function whiteboardMetadata(ctx: Context) {
  ctx.metadata.registerExtractor({
    id: 'whiteboard',
    extensions: ['yoloboard'],
    extract: (bytes) => extractBoard(bytes, ctx.markdownHost.list()),
    rewrite: rewriteBoard,
  })
  ctx.on('markdown/host-syntax-changed', () => ctx.metadata.reindex(['yoloboard']))
}
whiteboardMetadata.inject = ['metadata', 'markdownHost']
