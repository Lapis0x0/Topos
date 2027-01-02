import { relativePath } from '@topos/core/client'

/**
 * The text of a link to `target` written in `source`: a wikilink where the
 * vault uses them, by name unless another file has it, else a Markdown link.
 */
export function linkTo(target: string, source: string, files: readonly string[], wikilinks: boolean): string {
  const name = target.slice(target.lastIndexOf('/') + 1)
  const markdown = name.toLowerCase().endsWith('.md')
  const stem = markdown ? name.slice(0, -3) : name
  if (!wikilinks) {
    const from = source.includes('/') ? source.slice(0, source.lastIndexOf('/')) : ''
    return `[${stem}](${encodeURI(relativePath(from, target))})`
  }
  const taken = files.some((path) => path !== target && path.slice(path.lastIndexOf('/') + 1).toLowerCase() === name.toLowerCase())
  return `[[${taken ? (markdown ? target.slice(0, -3) : target) : stem}]]`
}
