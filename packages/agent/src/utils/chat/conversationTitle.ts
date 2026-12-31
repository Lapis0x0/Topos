export const isUntitledConversationTitle = (title: string | null | undefined): boolean => !title?.trim()

export const getConversationDisplayTitle = (title: string | null | undefined, fallback: string): string => title?.trim() || fallback

const TITLE_MAX = 60

/** A conversation is named after what was first said in it: the first line, cut at a word when it is long. */
export const titleFromMessage = (text: string): string => {
  const line =
    text
      .split('\n')
      .map((part) => part.trim())
      .find(Boolean) ?? ''
  if (line.length <= TITLE_MAX) return line
  const cut = line.slice(0, TITLE_MAX)
  const space = cut.lastIndexOf(' ')
  return `${(space > TITLE_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}
