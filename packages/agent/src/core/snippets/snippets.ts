import type { App } from '../../platform/app.ts'

/** Short prompts the person keeps in one note, to put into the input box with `/`. */
export type SnippetEntry = {
  id: string
  trigger: string
  description?: string
  content: string
}

export const SNIPPETS_PATH = 'Topos/snippets.md'

/** What the snippets note starts with. */
export const DEFAULT_SNIPPETS_TEMPLATE = `<!--
Snippets: split by \`## trigger\`. Each block is a short prompt that gets inserted into the chat input.
Do not use \`##\` / \`###\` inside the body, they would be treated as new snippets.
-->

## translate
> Translate the selection into English

Please translate the following content into English while preserving the original tone:

## review
> Code review

Please review the code below, focusing on: edge cases, error handling, naming and readability.
`

/**
 * Split off a leading YAML frontmatter block (`---\n...\n---\n`) if present.
 * Returns the frontmatter prefix (including the trailing `---\n`) and the
 * remaining body. Only the very first block at the top of the file is
 * recognized — anything else is treated as snippet content.
 */
const splitLeadingFrontmatter = (content: string): { prefix: string; body: string } => {
  if (!content.startsWith('---\n')) {
    return { prefix: '', body: content }
  }
  const closingIndex = content.indexOf('\n---\n', 4)
  if (closingIndex === -1) {
    return { prefix: '', body: content }
  }
  const end = closingIndex + '\n---\n'.length
  return { prefix: content.slice(0, end), body: content.slice(end) }
}

const stripLeadingFrontmatter = (content: string): string => splitLeadingFrontmatter(content).body

const trimSurroundingBlankLines = (value: string): string => {
  return value.replace(/^(?:[ \t]*\r?\n)+/, '').replace(/(?:\r?\n[ \t]*)+$/, '')
}

/**
 * Parse a the snippets file file into SnippetEntry list.
 *
 * Rules:
 * - Only `## ` headings (exactly two `#`) are recognized as snippet triggers.
 * - The trigger text is the heading content after `## `, trimmed.
 * - If the first non-empty line after the heading is a single-line blockquote
 *   (`> ...`), it becomes `description`. Other forms are NOT a description.
 * - Everything from that point until the next `## ` heading (or EOF) is the
 *   body (with surrounding blank lines trimmed). Empty body -> filtered out.
 * - Duplicate triggers: the first wins, later ones are silently skipped.
 * - A leading YAML frontmatter block is ignored.
 */
export function parseSnippets(content: string): SnippetEntry[] {
  const stripped = stripLeadingFrontmatter(content)
  const lines = stripped.split(/\r?\n/)

  type RawBlock = { trigger: string; bodyLines: string[] }
  const blocks: RawBlock[] = []
  let current: RawBlock | null = null

  for (const line of lines) {
    const headingMatch = /^##[ \t]+(.+?)\s*$/.exec(line)
    // Reject `### ...` etc. — only exactly two `#`.
    const isExactlyH2 = headingMatch && !line.startsWith('###')
    if (isExactlyH2) {
      if (current) blocks.push(current)
      current = { trigger: headingMatch[1].trim(), bodyLines: [] }
      continue
    }
    if (current) {
      current.bodyLines.push(line)
    }
  }
  if (current) blocks.push(current)

  const entries: SnippetEntry[] = []
  const seenTriggers = new Set<string>()

  for (const block of blocks) {
    const trigger = block.trigger
    if (!trigger) continue
    if (seenTriggers.has(trigger)) continue

    let bodyLines = block.bodyLines
    let description: string | undefined

    // Description must be on the line IMMEDIATELY following the heading.
    // Any blank line between the heading and a `> ...` line means the
    // blockquote is body content, not a description.
    if (bodyLines.length > 0) {
      const candidate = bodyLines[0]
      const blockquoteMatch = /^>\s?(.*)$/.exec(candidate)
      if (blockquoteMatch) {
        description = blockquoteMatch[1].trim() || undefined
        bodyLines = bodyLines.slice(1)
      }
    }

    const body = trimSurroundingBlankLines(bodyLines.join('\n'))
    if (body.length === 0) continue

    seenTriggers.add(trigger)
    entries.push({
      id: trigger,
      trigger,
      description,
      content: body,
    })
  }

  return entries
}

export async function loadSnippetEntries(app: App): Promise<SnippetEntry[]> {
  const file = app.vault.getFileByPath(SNIPPETS_PATH)
  return file ? parseSnippets(await app.vault.read(file)) : []
}

/** Open the snippets note, made first when there is none. */
export async function openSnippetsFile(app: App): Promise<void> {
  if (!app.vault.getFileByPath(SNIPPETS_PATH)) await app.vault.create(SNIPPETS_PATH, DEFAULT_SNIPPETS_TEMPLATE)
  app.workspace.openFile(SNIPPETS_PATH)
}
