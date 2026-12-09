import { WidgetType, type EditorView } from '@codemirror/view'
import type { EditorState } from '@codemirror/state'
import type { Context } from '@topos/cordis'
import { basename, extname, linkDisplayName, splitLinktext } from '@topos/core/client'
import { mountRendered, type PostProcessor } from '@topos/markdown/client'
import { locateSubpath, stripBlockId } from '../shared/subpath.ts'

const IMAGE = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'avif', 'bmp']

/** Embeds inside embeds stop here, so a note that embeds itself does not recurse forever. */
const MAX_DEPTH = 3

/**
 * Fill `el` with what `![[target|alias]]` written in `sourcePath` shows: an
 * image (an alias like `300` or `300x200` sizes it), the note or the part of
 * it the subpath names rendered statically, or a link for any other file.
 * Resolves to a cleanup for what the rendered note set up.
 */
export async function fillEmbed(
  ctx: Context,
  el: HTMLElement,
  target: string,
  alias: string,
  sourcePath: string,
  depth: number,
): Promise<() => void> {
  const doc = el.ownerDocument
  const t = (key: string, params?: Record<string, string | number>) => ctx.i18n.t(key, params)
  const missing = (message: string) => {
    el.classList.add('topos-embed-missing')
    el.textContent = message
    return () => {}
  }
  const { linkpath, subpath } = splitLinktext(target)
  const resolved = await ctx.links.resolve(target, sourcePath)
  if (!resolved) return missing(t('obsidian.embed.missing', { name: linkpath }))
  const { path } = resolved
  const ext = extname(path)

  if (IMAGE.includes(ext)) {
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

  const title = doc.createElement('a')
  title.className = 'topos-embed-title'
  title.textContent = linkDisplayName(path) + (subpath ? ` › ${subpath.replace(/^\^/, '')}` : '')
  if (ext !== 'md' || depth >= MAX_DEPTH) {
    title.addEventListener('click', () => ctx.workspace.open(path))
    el.replaceChildren(title)
    return () => {}
  }

  const meta = await ctx.remote.service('metadata').get(path)
  const section = meta ? locateSubpath(meta, subpath) : null
  if (!meta || !section) return missing(t('obsidian.embed.missing', { name: target }))
  let text = meta.text.slice(section.from, section.to)
  if (subpath.startsWith('^')) text = stripBlockId(text)
  title.addEventListener('click', () => ctx.workspace.open(path, 'page', { line: section.line }))
  const body = doc.createElement('div')
  body.className = 'topos-embed-body'
  el.classList.add('topos-embed-note')
  el.replaceChildren(title, body)
  return mountRendered(ctx, body, text, { sourcePath: path, depth: depth + 1 })
}

/** Fill `el` and keep the cleanup; when cancelled first, clean up as soon as the fill finishes. */
function startFill(ctx: Context, el: HTMLElement, target: string, alias: string, sourcePath: string, depth: number): () => void {
  let cancelled = false
  let cleanup: (() => void) | undefined
  fillEmbed(ctx, el, target, alias, sourcePath, depth).then(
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
  return (root, { sourcePath, depth }) => {
    const cleanups = [...root.querySelectorAll<HTMLElement>('.topos-embed[data-embed]')].map((el) =>
      startFill(ctx, el, el.dataset.embed ?? '', el.dataset.alias ?? '', sourcePath, depth),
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
    widgetCleanups.set(el, startFill(this.ctx, el, this.target, this.alias, this.sourcePathOf(view.state), 0))
    return el
  }

  override destroy(dom: HTMLElement): void {
    widgetCleanups.get(dom)?.()
  }

  /** Clicks inside an embed are the embed's own (its title opens the note); they do not move the cursor. */
  override ignoreEvent(): boolean {
    return true
  }
}
