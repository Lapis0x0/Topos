import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'

/** Indentation, quote marks, a list marker and a checkbox: a line with no text of its own yet. */
const NO_TEXT = /^[\s>]*(?:(?:[-*+]|\d+[.)])(?:\s+(?:\[[^\]]\]\s*)?)?)?$/
const INDENTED = /^(?:\s*>\s?)*(?:\t| {2,})/

/**
 * Whether Shift+Tab at the caret moves the line out a level rather than asking
 * for a completion: the line is indented and the caret stands before its text,
 * as it does on a new list item. Once there is text before the caret, the key
 * asks for what comes next.
 */
export function outdentsAt(beforeCaret: string): boolean {
  return INDENTED.test(beforeCaret) && NO_TEXT.test(beforeCaret)
}

/** Whether the caret is in a block of code, on a line that is indented and has nothing else. What comes next is wanted there more than a level less. */
export function onBareIndentOfCode(state: EditorState): boolean {
  const { main } = state.selection
  if (!main.empty) return false
  const { text } = state.doc.lineAt(main.head)
  let inCode = false
  let inQuote = false
  for (let node = syntaxTree(state).resolveInner(main.head, -1); node.parent; node = node.parent) {
    inCode ||= node.name === 'FencedCode' || node.name === 'CodeBlock'
    inQuote ||= node.name === 'Blockquote'
  }
  return inCode && (inQuote ? /^(?:\s*>)+\s{2,}$/ : /^\s+$/).test(text)
}
