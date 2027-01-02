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
