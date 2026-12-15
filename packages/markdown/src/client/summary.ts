/**
 * What a row or card shows about a note without opening it: how long it is
 * and the start of its text. Both are approximations meant for reading at a
 * glance, not exact counts.
 */
export interface NoteSummary {
  /** CJK characters count one each; other runs of letters and digits count one per word. */
  words: number
  /** The first paragraph of prose, without Markdown syntax, cut to `PREVIEW_LENGTH`. */
  preview: string
}

export const PREVIEW_LENGTH = 160

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu

export function summarizeNote(text: string): NoteSummary {
  const body = text.replace(FRONTMATTER, '')
  return { words: countWords(body), preview: previewOf(body) }
}

function countWords(body: string): number {
  const prose = plain(body.replace(/^```[\s\S]*?^```/gm, ' '))
  const cjk = prose.match(CJK)?.length ?? 0
  const rest = prose.replace(CJK, ' ').match(WORD)?.length ?? 0
  return cjk + rest
}

function previewOf(body: string): string {
  const lines = body.split(/\r?\n/)
  let inFence = false
  const paragraph: string[] = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inFence = !inFence
      if (paragraph.length) break
      continue
    }
    if (inFence) continue
    const skippable =
      trimmed === '' || /^#{1,6}\s/.test(trimmed) || /^(#[^\s#]+\s*)+$/.test(trimmed) || /^>\s*\[!/.test(trimmed) || /^%%/.test(trimmed)
    if (skippable) {
      if (paragraph.length) break
      continue
    }
    paragraph.push(
      trimmed
        .replace(/^>\s?/, '')
        .replace(/^[-*+]\s+(\[.\]\s+)?/, '')
        .replace(/^\d+[.)]\s+/, ''),
    )
  }
  const text = plain(paragraph.join(' ')).replace(/\s+/g, ' ').trim()
  return text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH - 1).trimEnd()}…` : text
}

/** Markdown syntax removed, link targets replaced by what they show. */
function plain(markdown: string): string {
  return markdown
    .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/!?\[\[([^\]]+)\]\]/g, (_, target: string) => target.replace(/#\^?/, ' › ').replace(/\.md$/, ''))
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__|==|~~|\*|_)(?=\S)([^\n]*?\S)\1/g, '$2')
    .replace(/%%[\s\S]*?%%/g, ' ')
    .replace(/\^[\w-]+$/gm, '')
}
