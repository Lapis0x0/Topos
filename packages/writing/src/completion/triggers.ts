import type { Trigger } from '../config.ts'

/** The rule the text before the caret ends in, if any: where what it matched starts, for a rule that replaces it. */
export function matchTrigger(triggers: readonly Trigger[], before: string): { replaceLength: number | null } | null {
  const trimmed = before.trimEnd()
  for (const { type, pattern, enabled, acceptMode } of triggers) {
    if (!enabled || !pattern.trim()) continue
    const replaces = acceptMode === 'replace'
    if (type === 'string') {
      if (before.endsWith(pattern)) return { replaceLength: replaces ? pattern.length : null }
      if (!replaces && trimmed.endsWith(pattern)) return { replaceLength: null }
      continue
    }
    let regex: RegExp
    try {
      regex = new RegExp(pattern)
    } catch {
      // still being written in the settings
      continue
    }
    const match = regex.exec(before)
    if (match && (!replaces || match.index + match[0].length === before.length))
      return { replaceLength: replaces ? before.length - match.index : null }
    if (!replaces && regex.test(trimmed)) return { replaceLength: null }
  }
  return null
}
