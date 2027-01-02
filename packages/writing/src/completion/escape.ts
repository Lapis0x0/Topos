const CODE = /(`{1,3})[\s\S]*?\1/g

const escapeProse = (text: string) =>
  text
    .replace(/<(\w+)>/g, '\\<$1\\>')
    .replace(/(\s|^)<(\w+)/g, '$1\\<$2')
    .replace(/(\w+)>(\s|$)/g, '$1\\>$2')

/** Generated text made safe to put in a note: what Markdown would take for an HTML tag is escaped, code is left alone. */
export function escapeGenerated(text: string): string {
  let result = ''
  let end = 0
  for (const match of text.matchAll(CODE)) {
    result += escapeProse(text.slice(end, match.index)) + match[0]
    end = match.index + match[0].length
  }
  return result + escapeProse(text.slice(end))
}
