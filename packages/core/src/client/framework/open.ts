import type { Context } from '@topos/cordis'
import { locateSubpath, parseAddress } from '../../shared/index.ts'

/**
 * Show an address in the workspace. A heading or block opens its file
 * scrolled to it. Until the layout tree arrives, only vault paths open.
 */
export async function openAddress(ctx: Context, address: string): Promise<void> {
  const target = parseAddress(address)
  if (target.scheme !== 'path' || target.folder) return
  const subpath = target.block !== undefined ? `^${target.block}` : (target.heading ?? '')
  if (!subpath) {
    ctx.workspace.open(target.path)
    return
  }
  const meta = await ctx.remote.service('metadata').get(target.path)
  const section = meta ? locateSubpath(meta, subpath) : null
  ctx.workspace.open(target.path, section ? { reveal: { line: section.line } } : {})
}
