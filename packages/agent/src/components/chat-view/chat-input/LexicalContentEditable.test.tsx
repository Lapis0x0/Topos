// @vitest-environment happy-dom
import { act, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { $createParagraphNode, $createTextNode, $getRoot, $getSelection, $isRangeSelection, type LexicalEditor } from 'lexical'
import { expect, it, vi } from 'vitest'

vi.mock('../../../contexts/app-context.tsx', () => ({
  useApp: () => ({ workspace: { getActiveFile: () => null, onActiveFileChange: () => () => {} } }),
}))
vi.mock('./plugins/mention/MentionPlugin.tsx', () => ({ default: () => null }))

import LexicalContentEditable from './LexicalContentEditable.tsx'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('has the focus and its caret at the end as soon as it is shown, so neither undoes a key pressed before the next frame', () => {
  const frame = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(0)
  const host = document.body.appendChild(document.createElement('div'))
  const react = createRoot(host)
  const editorRef = createRef<LexicalEditor>()
  const contentEditableRef = createRef<HTMLDivElement>()
  act(() =>
    react.render(
      <LexicalContentEditable
        editorRef={editorRef}
        contentEditableRef={contentEditableRef}
        initialEditorState={() => void $getRoot().append($createParagraphNode().append($createTextNode('A question')))}
        autoFocus
      />,
    ),
  )
  expect(contentEditableRef.current).not.toBeNull()
  expect(document.activeElement).toBe(contentEditableRef.current)
  const caret = editorRef.current!.getEditorState().read(() => {
    const selection = $getSelection()
    return $isRangeSelection(selection) && selection.isCollapsed() ? selection.anchor.offset : undefined
  })
  expect(caret).toBe('A question'.length)
  act(() => react.unmount())
  host.remove()
  frame.mockRestore()
})
