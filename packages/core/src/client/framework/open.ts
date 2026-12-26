import type { Context } from '@topos/cordis'
import { locateSubpath, parseAddress } from '../../shared/index.ts'

/**
 * Show an address in the stage: a file, a folder, a `topos:` page, or a
 * place inside a file. For a place, the file opens with a reveal request
 * holding the fragment for its view to read; when the metadata index can
 * find the place (Markdown headings and blocks), the request also holds the
 * line, which text views read.
 */
export async function openAddress(ctx: Context, address: string): Promise<void> {
  const target = parseAddress(address)
  if (target.scheme !== 'path' || target.fragment === undefined) {
    ctx.workspace.open(address, { reveal: { focus: true } })
    return
  }
  const { fragment } = target
  const meta = await ctx.remote.service('metadata').get(target.path)
  const section = meta ? locateSubpath(meta, fragment) : null
  ctx.workspace.open(target.path, { reveal: section ? { fragment, line: section.line } : { fragment, focus: true } })
}
