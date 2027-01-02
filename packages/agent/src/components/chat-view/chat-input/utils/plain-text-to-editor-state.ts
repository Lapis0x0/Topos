import type { SerializedEditorState, SerializedElementNode, SerializedLexicalNode } from 'lexical'

const toNodes = (text: string): SerializedLexicalNode[] =>
  text
    .split('\n')
    .flatMap((line, index) => [
      ...(index > 0 ? [{ type: 'linebreak', version: 1 }] : []),
      ...(line ? [{ detail: 0, format: 0, mode: 'normal', style: '', text: line, type: 'text', version: 1 }] : []),
    ])

export const plainTextToEditorState = (text: string): SerializedEditorState =>
  ({
    root: {
      children: [{ children: toNodes(text), direction: null, format: '', indent: 0, type: 'paragraph', version: 1 }],
      direction: null,
      format: '',
      indent: 0,
      type: 'root',
      version: 1,
    },
  }) as unknown as SerializedEditorState

/** The draft with `text` on a new line after it; mentions in the draft stay what they are. */
export function appendPlainText(state: SerializedEditorState | null, text: string): SerializedEditorState {
  const last = state?.root.children.at(-1) as SerializedElementNode | undefined
  if (!state || !last?.children) return plainTextToEditorState(text)
  const children = [...last.children, ...toNodes(last.children.length ? `\n${text}` : text)]
  return { root: { ...state.root, children: [...state.root.children.slice(0, -1), { ...last, children } as SerializedElementNode] } }
}
