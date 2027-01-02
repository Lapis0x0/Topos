import type { TextRequest } from '@topos/models/client'

const CURSOR = '<<CURSOR>>'

export interface Surroundings {
  title: string
  path: string
  before: string
  after: string
  /** What the question is about; `before` and `after` are then the text around it. */
  selection?: string
}

const SCOPE = `Scope rules:
1. The text between <selected_text_start> and </selected_text_end> is the only target of the user's request.
2. Do not translate, rewrite, summarize, or explain text outside the selected text unless the user explicitly asks for broader context.
3. Use the surrounding text only to understand the selected text.
4. Your output should correspond only to the selected text.
5. If the user's request is ambiguous, assume it applies only to the selected text.`

/** What goes with every question: where the person is, and the text around. */
export function askSystemPrompt({ title, path, before, after, selection }: Surroundings): string {
  const file = [title && `File title: ${title}`, path && `File path: ${path}`]
  const around = before + after
  const body =
    selection === undefined
      ? [
          'The user is asking a question in the context of their current document.',
          ...file,
          around.trim() &&
            `Here is the text around the cursor (context). The marker ${CURSOR} indicates the cursor position:\n"""\n${before}${CURSOR}${after}\n"""`,
          "Answer the user's question based on this context when relevant.",
        ]
      : [
          'You are answering a request about a user-selected passage.',
          SCOPE,
          ...file,
          `<selection_context>\n${before}<selected_text_start>\n${selection}\n</selected_text_end>${after}\n</selection_context>`,
        ]
  return [
    "You help the user inside their notes. Answer in the language of the user's request, in Markdown, directly and without preamble: the answer may be put into the note as it is.",
    '# Editor Snapshot',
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
