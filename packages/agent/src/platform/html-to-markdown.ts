import TurndownService from 'turndown'

let service: TurndownService | undefined

/** A piece of the page as the Markdown that would show it. */
export function htmlToMarkdown(html: string): string {
  service ??= new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' })
  return service.turndown(html)
}
