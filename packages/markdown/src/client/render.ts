import type { Context } from '@topos/cordis'
import { dirname, joinVaultPath, normalizeVaultPath, pageScheme } from '@topos/core/client'
import { DOC_CLASS, ensureMath, importTemml, isMathReady, renderHTML, renderStylesheet, type RenderOptions } from '@topos/markdown-editor'

/** Where a rendered fragment came from, for the post-processors. */
export interface RenderInfo {
  /** The vault path of the file the Markdown belongs to (links and images resolve against it). */
  sourcePath: string
  /**
   * The addresses of the cards (and the page) this fragment is inside,
   * outermost first. Embeds pass it to the framework, which shows an address
   * already in the chain as a link instead of embedding it again.
   */
  embedChain: readonly string[]
}

/** How rendered Markdown is laid out, for a place that has to match an editor showing the same text line for line. */
export type RenderLayout = Pick<RenderOptions, 'sections' | 'breaks'>

/**
 * Finishes rendered HTML once it is in the page: fills embeds, wires links.
 * May return a cleanup, run when the fragment is replaced or removed.
 */
export type PostProcessor = (root: HTMLElement, info: RenderInfo) => void | (() => void)

/**
 * The URL an image `src` written in `sourcePath` is served from: as written
 * for http(s), the host's file URL for a vault path, null for anything else.
 */
export function imageUrl(ctx: Context, src: string, sourcePath: string): string | null {
  if (/^https?:\/\//i.test(src)) return src
  if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return null
  try {
    const decoded = decodeURI(src.split(/[?#]/)[0]!)
    const path = decoded.startsWith('/') ? normalizeVaultPath(decoded.slice(1)) : joinVaultPath(dirname(sourcePath), decoded)
    return ctx.remote.fileUrl(path)
  } catch {
    return null
  }
}

/**
 * Markdown as static HTML, with every registered syntax: the same grammar
 * and the same look as the editor, for places that show a note without
 * editing it (embeds, whiteboard cards). Needs `markdown` and `remote`.
 */
export function renderMarkdown(ctx: Context, text: string, sourcePath: string, layout: RenderLayout = {}): string {
  return renderHTML(text, {
    ...layout,
    syntax: ctx.markdown.syntaxes.getSnapshot(),
    image: (src) => imageUrl(ctx, src, sourcePath),
  })
}

const STYLE_ID = 'topos-markdown-render'

/** Add the rendered-Markdown stylesheet to `doc` once. */
function ensureStylesheet(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = STYLE_ID
  const fill = () => (style.textContent = renderStylesheet(pageScheme.current()))
  fill()
  pageScheme.subscribe(fill)
  doc.head.append(style)
}

/**
 * Render `text` into `root` and run the post-processors on it. Returns a
 * cleanup that undoes what the post-processors set up.
 */
export function mountRendered(ctx: Context, root: HTMLElement, text: string, info: RenderInfo, layout?: RenderLayout): () => void {
  ensureStylesheet(root.ownerDocument)
  root.classList.add(DOC_CLASS, 'topos-rendered')
  let cleanups: (() => void)[] = []
  const clean = () => {
    for (const cleanup of cleanups) cleanup()
    cleanups = []
  }
  const draw = () => {
    clean()
    root.innerHTML = renderMarkdown(ctx, text, info.sourcePath, layout)
    for (const process of ctx.markdown.postProcessors()) {
      try {
        const cleanup = process(root, info)
        if (cleanup) cleanups.push(cleanup)
      } catch (error) {
        ctx.logger('markdown').warn(error)
      }
    }
  }
  draw()
  let gone = false
  // formulas show their source until the library that draws them is there; it loads with the first one
  if (!isMathReady() && root.querySelector('.om-math-source')) ensureMath(importTemml, () => gone || draw())
  return () => {
    gone = true
    clean()
  }
}

/**
 * The post-processor core adds: a click on a relative link opens the file it
 * points to in the workspace; other links open outside the app.
 */
export function linkPostProcessor(ctx: Context): PostProcessor {
  return (root, { sourcePath }) => {
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest?.('a[href]')
      if (!anchor || !root.contains(anchor)) return
      const href = anchor.getAttribute('href')!
      if (href.startsWith('#')) return
      event.preventDefault()
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
        root.ownerDocument.defaultView?.open(href, '_blank', 'noopener')
        return
      }
      try {
        const decoded = decodeURI(href.split('#')[0]!)
        const path = decoded.startsWith('/') ? normalizeVaultPath(decoded.slice(1)) : joinVaultPath(dirname(sourcePath), decoded)
        ctx.workspace.open(path, { reveal: { focus: true } })
      } catch (error) {
        ctx.logger('markdown').warn(error)
      }
    }
    root.addEventListener('click', onClick)
    return () => root.removeEventListener('click', onClick)
  }
}
