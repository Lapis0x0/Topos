import type { SerializedEditorState, SerializedLexicalNode } from 'lexical'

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
