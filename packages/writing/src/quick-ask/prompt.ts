import type { TextRequest } from '@topos/models/client'

const CURSOR = '<<CURSOR>>'

export interface Surroundings {
  title: string
  path: string
  before: string
  after: string
  /** The question is about a selection; `before` and `after` are then the text around it. */
  selected: boolean
}

const SCOPE = `Scope rules:
1. The selected passage is the only target of the user's request.
2. Do not translate, rewrite, summarize, or explain text outside the selected passage unless the user explicitly asks for broader context.
3. Use the surrounding text only to understand the selected passage.
4. Your output should correspond only to the selected passage.
5. If the user's request is ambiguous, assume it applies only to the selected passage.`

/** What the agent is told of the place a question comes from, besides the question and the quoted selection. */
export function askContext({ title, path, before, after, selected }: Surroundings): string {
  const file = [title && `File title: ${title}`, path && `File path: ${path}`]
  const body = selected
    ? [
        'The user is asking about the passage they selected, which is quoted in the message.',
        SCOPE,
        ...file,
        `The text around it:\n<selection_context>\n${before}<<SELECTED PASSAGE>>${after}\n</selection_context>`,
      ]
    : [
        'The user is asking in the context of their current document.',
        ...file,
        (before + after).trim() &&
          `Here is the text around the cursor. The marker ${CURSOR} indicates the cursor position:\n"""\n${before}${CURSOR}${after}\n"""`,
        'Go by it when it is relevant.',
      ]
  return [
    'The user asks from a small window inside a note. Answer directly and without preamble, in the language of the request: the answer may be put into the note as it is.',
    ...body,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** No more of the note than this goes along for it to be continued. */
export const CONTINUE_CONTEXT = 8000

/** The note goes on from `context`, as `instruction` says if there is one. */
export function continuePrompt(title: string, context: string, instruction: string): Pick<TextRequest, 'system' | 'messages'> {
  const known = context.trim() !== ''
  const cue = known
    ? 'Continue writing directly from the end of <context_to_continue>.'
    : instruction
      ? 'Write according to the instruction above.'
      : 'Begin writing new content based on the file title above.'
  return {
    system: `You are continuing the user's writing directly inside their document. Your output will be inserted verbatim at the point where the given context ends.

Rules:
- Continue seamlessly from the exact end of the context in <context_to_continue> — do not repeat, rephrase, or summarize any of it.
- If an instruction is given below, treat it as a directive for what the continuation should contain or how it should be shaped, not as a question to answer conversationally.
- Match the existing language, tone, register, and formatting (headings, lists, emphasis, etc.) of the context, unless the instruction says otherwise.
- Output only the continuation text itself: no preamble, no explanations, no meta-commentary, no code fences or quotation wrapping, no restating the instruction or title.
- End at a natural stopping point (end of a sentence, thought, or paragraph) rather than trailing off mid-sentence.`,
    messages: [
      {
        role: 'user',
        content: [
          title && `File title: ${title}`,
          instruction && `Instruction for this continuation:\n${instruction}`,
          known && `<context_to_continue>\n${context}\n</context_to_continue>`,
          cue,
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
    ],
  }
}
