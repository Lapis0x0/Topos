/**
 * What an AI agent changed and the person has not looked at yet, kept as the
 * text each file had before: what the agent did is what differs from it. The
 * views of a file mark the difference where it is, and let the person keep it
 * or take it back.
 *
 * What the person writes meanwhile is not the agent's: the view it is written
 * in puts it in the text kept too.
 */
export interface PendingEditsApi {
  /** Every file with such changes: its path, and its text before them. */
  all(): Record<string, string>
  /** The text of `path` before the changes still pending; null when none are. */
  set(path: string, original: string | null): Promise<void>
}
