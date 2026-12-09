import type { FileMetadata } from '@topos/core/client'

/** A part of a note: where it starts and ends in the note's text, and its first line (0-based). */
export interface Section {
  from: number
  to: number
  line: number
}

const lineOf = (text: string, offset: number) => {
  let line = 0
  for (let i = text.indexOf('\n'); i >= 0 && i < offset; i = text.indexOf('\n', i + 1)) line++
  return line
}

/**
 * The part of a note a link's subpath names, as Obsidian reads it: `^id` is
 * the block with that id; anything else is a heading (the last of `A#B`),
 * matched exactly first and then ignoring case, and its section runs to the
 * next heading of the same or a higher level. Null when nothing matches; the
 * whole note for an empty subpath.
 */
export function locateSubpath(meta: FileMetadata, subpath: string): Section | null {
  const { text } = meta
  if (subpath === '') return { from: 0, to: text.length, line: 0 }
  if (subpath.startsWith('^')) {
    const block = meta.blocks.find((b) => b.id === subpath.slice(1))
    return block ? { from: block.from, to: block.to, line: lineOf(text, block.from) } : null
  }
  const name = subpath.split('#').filter(Boolean).pop()?.trim() ?? ''
  const index =
    meta.headings.findIndex((h) => h.text === name) >= 0
      ? meta.headings.findIndex((h) => h.text === name)
      : meta.headings.findIndex((h) => h.text.toLowerCase() === name.toLowerCase())
  if (index < 0) return null
  const heading = meta.headings[index]!
  const next = meta.headings.slice(index + 1).find((h) => h.level <= heading.level)
  return { from: heading.from, to: next ? next.from : text.length, line: lineOf(text, heading.from) }
}

/** The text of a block without its trailing `^id`. */
export function stripBlockId(text: string): string {
  return text.replace(/[ \t]+\^[A-Za-z0-9-]+[ \t]*$/, '')
}
