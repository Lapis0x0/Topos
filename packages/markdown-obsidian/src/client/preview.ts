import type { Context } from '@topos/cordis'
import { formatAddress, parseAddress, splitLinktext } from '@topos/core/client'

/**
 * Link previews: resting the pointer on a wikilink, in the editor or in a
 * rendered note, previews the note it points to. The framework does the
 * hovering and the float (`ctx.previews`); this only says where a wikilink
 * points, resolved from the note it sits in.
 */
export function linkPreviews(ctx: Context) {
  ctx.previews.register({
    id: 'obsidian.wikilinks',
    selector: '.topos-wikilink[data-wikilink]',
    async resolve(element, around) {
      const text = element.getAttribute('data-wikilink')!
      let source = ''
      try {
        const target = around === undefined ? undefined : parseAddress(around)
        if (target?.scheme === 'path') source = target.path
      } catch {
        // not an address: resolve from the vault root
      }
      const resolved = await ctx.links.resolve(text, source)
      if (!resolved) return undefined
      const { subpath } = splitLinktext(text)
      return formatAddress({ scheme: 'path', path: resolved.path, folder: false, ...(subpath ? { fragment: subpath } : {}) })
    },
  })
}
linkPreviews.inject = ['previews', 'links']
