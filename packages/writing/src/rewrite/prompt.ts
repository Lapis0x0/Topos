import type { TextRequest } from '@topos/models/client'

type Prompt = Pick<TextRequest, 'system' | 'messages'>

export const rewritePrompt = (instruction: string, selected: string): Prompt => ({
  system:
    'Rewrite only the selected markdown according to the instruction. Preserve markdown structure unless the instruction requires changing it. Output only the complete replacement text, with no explanation and no code fence wrapping the response.',
  messages: [{ role: 'user', content: `Instruction:\n${instruction.trim()}\n\nSelected markdown:\n${selected}` }],
})

export const lengthPrompt = (passage: { title: string; before: string; selected: string; after: string }, ratio: number): Prompt => ({
  system:
    'Rewrite only the selected passage according to the requested output length. Use the provided context to infer an appropriate direction and style. Return valid Markdown that can replace the selection at its current location. Output only the complete replacement text, without explanations, labels, or code fences.',
  messages: [
    {
      role: 'user',
      content: `<document_title>
${passage.title}
</document_title>

<context_before>
${passage.before}
</context_before>

<selection>
${passage.selected}
</selection>

<context_after>
${passage.after}
</context_after>

<target_length>
Rewrite the selection to approximately ${ratio.toFixed(2)} times its original length.
</target_length>`,
    },
  ],
})

/** The answer without the code fence some models put around it all, unless the selection had one. */
export function unfenced(answer: string, selected: string): string {
  if (selected.trimStart().startsWith('```')) return answer
  const lines = answer.split('\n')
  if (!lines[0]!.trim().startsWith('```')) return answer
  lines.shift()
  if (lines.at(-1)?.trim() === '```') lines.pop()
  return lines.join('\n')
}
