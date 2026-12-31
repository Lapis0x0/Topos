export const isUntitledConversationTitle = (title: string | null | undefined): boolean => !title?.trim()

export const getConversationDisplayTitle = (title: string | null | undefined, fallback: string): string => title?.trim() || fallback

/** As wide as a row of the sidebar, in Latin letters; a Chinese character takes two. */
const TITLE_WIDTH = 24

/** A conversation is named after what was first said in it: the first line, cut at a word when it is long. */
export const titleFromMessage = (text: string): string => {
  const line =
    text
      .split('\n')
      .map((part) => part.trim())
      .find(Boolean) ?? ''
  let width = 0
  let cut = ''
  for (const char of line) {
    width += /[\u2e80-\uffef]/.test(char) ? 2 : 1
    if (width > TITLE_WIDTH) {
      const space = cut.lastIndexOf(' ')
      return `${(space > cut.length / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
    }
    cut += char
  }
  return line
}
