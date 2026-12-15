import { WidgetType, type EditorView } from '@codemirror/view'
import type { EditorState } from '@codemirror/state'
import type { Context } from '@topos/cordis'
import { basename, extname, formatAddress, splitLinktext } from '@topos/core/client'
import type { PostProcessor } from '@topos/markdown/client'

const IMAGE = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'avif', 'bmp']

/**
 * Fill `el` with what `![[target|alias]]` written in `sourcePath` shows: an
 * image (an alias like `300` or `300x200` sizes it), or the framework's card
 * for the file, heading or block it names. `chain` is the embed chain `el`
 * sits in (see `RenderInfo.embedChain`). Resolves to a cleanup.
 */
export async function fillEmbed(
  ctx: Context,
  el: HTMLElement,
  target: string,
  alias: string,
  sourcePath: string,
  chain: readonly string[],
): Promise<() => void> {
  const doc = el.ownerDocument
  const { linkpath, subpath } = splitLinktext(target)
  const resolved = await ctx.links.resolve(target, sourcePath)
  if (!resolved) {
    el.classList.add('topos-embed-missing')
    el.textContent = ctx.i18n.t('obsidian.embed.missing', { name: linkpath })
    return () => {}
  }
  const { path } = resolved

  if (IMAGE.includes(extname(path))) {
    const img = doc.createElement('img')
    img.src = ctx.remote.fileUrl(path)
    img.alt = basename(path)
    const size = /^(\d+)(?:x(\d+))?$/.exec(alias.trim())
    if (size) {
      img.width = Number(size[1])
      if (size[2]) img.height = Number(size[2])
    }
    el.classList.add('topos-embed-image')
    el.replaceChildren(img)
    return () => {}
  }

  const part = subpath.startsWith('^') ? { block: subpath.slice(1) } : subpath ? { heading: subpath } : {}
  const address = formatAddress({ scheme: 'path', path, folder: false, ...part })
  el.replaceChildren()
  return ctx.views.embed(el, { address, scale: 'card', chain })
}

/** Fill `el` and keep the cleanup; when cancelled first, clean up as soon as the fill finishes. */
function startFill(ctx: Context, el: HTMLElement, target: string, alias: string, sourcePath: string, chain: readonly string[]): () => void {
  let cancelled = false
  let cleanup: (() => void) | undefined
  fillEmbed(ctx, el, target, alias, sourcePath, chain).then(
    (done) => (cancelled ? done() : (cleanup = done)),
    (error: unknown) => ctx.logger('embed').warn(error),
  )
  return () => {
    cancelled = true
    cleanup?.()
  }
}

/** Fills the embed placeholders of rendered Markdown, and makes its wikilinks follow on click. */
export function embedPostProcessor(ctx: Context, follow: (target: string, sourcePath: string) => void): PostProcessor {
  return (root, { sourcePath, embedChain }) => {
    const cleanups = [...root.querySelectorAll<HTMLElement>('.topos-embed[data-embed]')].map((el) =>
      startFill(ctx, el, el.dataset.embed ?? '', el.dataset.alias ?? '', sourcePath, embedChain),
    )
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('.topos-wikilink[data-wikilink]')
      // a link inside a nested embed belongs to that embed's note
      if (!link || link.closest('.topos-rendered') !== root) return
      event.preventDefault()
      follow(link.getAttribute('data-wikilink')!, sourcePath)
    }
    root.addEventListener('click', onClick)
    return () => {
      root.removeEventListener('click', onClick)
      cleanups.forEach((cleanup) => cleanup())
    }
  }
}

const widgetCleanups = new WeakMap<HTMLElement, () => void>()

/** An embed shown in place of its source in the editor's live preview. */
export class EmbedWidget extends WidgetType {
  constructor(
    private ctx: Context,
    readonly target: string,
    readonly alias: string,
    private sourcePathOf: (state: EditorState) => string,
  ) {
    super()
  }

  override eq(other: EmbedWidget): boolean {
    return other.target === this.target && other.alias === this.alias
  }

  toDOM(view: EditorView): HTMLElement {
    const el = view.dom.ownerDocument.createElement('span')
    el.className = 'topos-embed'
    el.dataset.embed = this.target
    const sourcePath = this.sourcePathOf(view.state)
    widgetCleanups.set(el, startFill(this.ctx, el, this.target, this.alias, sourcePath, [sourcePath]))
    return el
  }

  override destroy(dom: HTMLElement): void {
    widgetCleanups.get(dom)?.()
  }

  /** Clicks inside an embed are the embed's own (its card's title opens the note); they do not move the cursor. */
  override ignoreEvent(): boolean {
    return true
  }
}
