import type { CompletionLength } from '../config.ts'

/** How many alternatives one request asks for. */
export const CANDIDATES = 3
const SEPARATOR = '<next_suggestion/>'
const MASK = '<mask/>'

const LENGTHS: Record<CompletionLength, string> = {
  short: 'Keep the completion short (about 1-2 sentences, roughly 40-120 characters). Avoid starting a new section.',
  medium: 'Keep the completion medium length (about 2-5 sentences, roughly 120-300 characters).',
  long: 'Prefer a longer continuation (multiple sentences or paragraphs, roughly 300-800 characters) when appropriate.',
}

export function completionSystemPrompt(length: CompletionLength, constraints: string): string {
  return [
    `Your job is to predict the most logical text that should be written at the location of the ${MASK}. Your answer can be either code, a single word, or multiple sentences. Your answer must be in the same language as the text that is already there.`,
    `Additional constraints:\n${[LENGTHS[length], constraints.trim()].filter(Boolean).join('\n')}`,
    `Output only the text that should appear at the ${MASK}. Do not include explanations, labels, or formatting.`,
    `Give ${CANDIDATES} alternative completions, separated by ${SEPARATOR}.
- Each must fit at the ${MASK} on its own and follow the rules above, including length.
- Take different directions when the context allows; if only one continuation makes sense, similar ones are fine.
- No numbering, labels, or commentary.`,
  ].join('\n\n')
}

/** Four fifths of the context from before the caret, one from after. */
export function splitContext(range: number): { before: number; after: number } {
  const before = Math.round((range * 4) / 5)
  return { before, after: range - before }
}

export function completionUserMessage(title: string, before: string, after: string, replaced: string | null): string {
  const heading = title ? `File title:\n${title}\n\n` : ''
  if (replaced !== null)
    return `${heading}This is an inline replacement request. Each candidate will replace the content inside <text_to_replace>.
For each candidate, the final document text will be <text_before_cursor> with <text_to_replace> replaced by the candidate, followed by <text_after_cursor>.

<text_before_cursor>
${before}
</text_before_cursor>
<text_to_replace>
${replaced}
</text_to_replace>
<text_after_cursor>
${after}
</text_after_cursor>

Return ${CANDIDATES} replacement candidates for <text_to_replace>, separated by ${SEPARATOR}.`
  return `${heading}This is an inline completion request. The ${MASK} is the cursor position between <text_before_cursor> and <text_after_cursor>.
For each candidate, the final document text will be: <text_before_cursor> + candidate + <text_after_cursor>.
Each candidate continues exactly from the end of <text_before_cursor>.

<text_before_cursor>
${before}
</text_before_cursor>
${MASK}
<text_after_cursor>
${after}
</text_after_cursor>

Return ${CANDIDATES} candidates for ${MASK}, separated by ${SEPARATOR}.`
}

/** Without the start of a separator that has only come in part, so that it never shows. */
function withoutPartialSeparator(text: string): string {
  for (let length = Math.min(text.length, SEPARATOR.length - 1); length > 0; length--)
    if (text.endsWith(SEPARATOR.slice(0, length))) return text.slice(0, -length)
  return text
}

/**
 * The candidates in what has been received so far. The last one is still
 * being written. A space the model puts first is kept only after a Latin word,
 * which would run into the next one without it.
 */
export function splitCandidates(received: string, before: string): string[] {
  const parts = received.split(SEPARATOR).slice(0, CANDIDATES)
  const last = received.split(SEPARATOR).length - 1
  return parts.map((part, index) => {
    const text = (index === last ? withoutPartialSeparator(part) : part).replace(/\r\n/g, '\n').trimEnd()
    const trimmed = text.trimStart()
    return trimmed && /^ /.test(text) && /[\w.,;:!?)]$/.test(before) && /^[\w(]/.test(trimmed) ? ` ${trimmed}` : trimmed
  })
}
