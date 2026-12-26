import type { Context } from '@topos/cordis'
import { dirname, resolveLinkpath, splitLinktext } from '@topos/core/client'

const listings = new WeakMap<object, { files: string[]; found: Map<string, boolean> }>()

/** What to say of a link in `sourcePath` when no file answers to it. Remembered for as long as the listing is the same. */
export function missingLink(ctx: Context, target: string, sourcePath: string): string | undefined {
  const entries = ctx.vault.entries.getSnapshot()
  let listing = listings.get(entries)
  if (!listing) listings.set(entries, (listing = { files: ctx.vault.files(), found: new Map() }))
  const { linkpath } = splitLinktext(target)
  if (linkpath === '') return undefined
  const key = `${dirname(sourcePath)}\n${linkpath}`
  let found = listing.found.get(key)
  if (found === undefined) listing.found.set(key, (found = resolveLinkpath(linkpath, sourcePath, listing.files) !== null))
  return found ? undefined : ctx.i18n.t('obsidian.link.create')
}
