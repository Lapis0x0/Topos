/** The note minus its frontmatter, which is metadata rather than what a card is about. */
export function noteBody(markdown: string): string {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(markdown)
  return match ? markdown.slice(match[0].length) : markdown
}
