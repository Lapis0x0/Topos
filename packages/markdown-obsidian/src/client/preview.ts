import type { Context } from '@topos/cordis'
import { formatAddress, parseAddress, splitLinktext } from '@topos/core/client'

/** How long the pointer rests on a link before its preview opens, in milliseconds. */
export const PREVIEW_DELAY = 600
/** How long a preview waits for the pointer to come over from the link before it goes. */
const LEAVE_GRACE = 300

/** The vault path of the note a link sits in: the page or card around it. */
function sourcePathOf(element: Element): string {
  const host = element.closest<HTMLElement>('[data-shown], .topos-embed-card[data-address], .topos-float [data-address]')
  const address = host?.dataset.shown ?? host?.dataset.address
  if (!address) return ''
  try {
    const target = parseAddress(address)
    return target.scheme === 'path' ? target.path : ''
  } catch {
    return ''
  }
}

/**
 * Link previews: resting the pointer on a wikilink, in the editor or in a
 * rendered note, opens the note it points to as a float at card size. The
 * float goes when the pointer leaves it (or never reaches it), unless the
 * person clicked, scrolled or dragged in it; pinning moves it into the layout.
 */
export function linkPreviews(ctx: Context) {
  ctx.effect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let hovered: Element | null = null
    let shown: { id: string; link: Element } | undefined

    const closeUnlessHeld = (id: string) => {
      const float = ctx.workspace.floats.getSnapshot().find((candidate) => candidate.id === id)
      if (!float || float.kept) return
      if (document.querySelector(`[data-float="${id}"]:hover`)) return
      ctx.workspace.closeFloat(id)
    }

    const onOver = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('.topos-wikilink[data-wikilink]') ?? null
      if (link === hovered) return
      hovered = link
      clearTimeout(timer)
      if (!link) return
      timer = setTimeout(() => {
        const text = link.getAttribute('data-wikilink')!
        void ctx.links.resolve(text, sourcePathOf(link)).then((resolved) => {
          if (!resolved || hovered !== link) return
          const { subpath } = splitLinktext(text)
          const part = subpath.startsWith('^') ? { block: subpath.slice(1) } : subpath ? { heading: subpath } : {}
          const address = formatAddress({ scheme: 'path', path: resolved.path, folder: false, ...part })
          const box = link.getBoundingClientRect()
          if (shown) closeUnlessHeld(shown.id)
          shown = {
            id: ctx.workspace.float(address, { x: Math.max(8, Math.min(box.left, innerWidth - 396)), y: box.bottom + 6, above: box.top }),
            link,
          }
        })
      }, PREVIEW_DELAY)
    }

    const onOut = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('.topos-wikilink')
      if (!link || link.contains(event.relatedTarget as Node | null)) return
      hovered = null
      clearTimeout(timer)
      const open = shown
      if (open?.link === link) setTimeout(() => closeUnlessHeld(open.id), LEAVE_GRACE)
    }

    document.addEventListener('mouseover', onOver)
    document.addEventListener('mouseout', onOut)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mouseover', onOver)
      document.removeEventListener('mouseout', onOut)
    }
  }, 'link previews')
}
linkPreviews.inject = ['workspace', 'links']
