import { Service, type Context } from '@topos/cordis'
import { inspectRegistrations } from '../../shared/index.ts'

declare module '@topos/cordis' {
  interface Context {
    previews: Previews
  }
}

/** How long the pointer rests on something before its preview opens, in milliseconds. */
export const PREVIEW_DELAY = 600
/** How long a preview waits for the pointer to come over from what opened it before it goes. */
const LEAVE_GRACE = 300

/**
 * A kind of element that points at an address, such as a wikilink in a note:
 * resting the pointer on one opens a preview of that address. Elements with
 * a `data-preview` attribute (framework references) need no source; their
 * attribute is the address.
 */
export interface PreviewSource {
  id: string
  /** Which elements, as a CSS selector. */
  selector: string
  /**
   * The address `element` points at, or undefined for none. `around` is the
   * address of the page or card the element sits in, for links relative to it.
   */
  resolve(element: Element, around: string | undefined): Promise<string | undefined> | string | undefined
}

/** The address of the page or card an element sits in: the framework marks each with `data-view-address`. */
export function addressAround(element: Element): string | undefined {
  return element.closest<HTMLElement>('[data-view-address]')?.dataset.viewAddress || undefined
}

/**
 * Hover previews (`ctx.previews`): resting the pointer on a reference, or on
 * an element of a registered source, opens the address as a float at card
 * size. The float goes when the pointer leaves it (or never reaches it),
 * unless the person clicked, scrolled or dragged in it; pinning moves it into
 * the layout. The framework owns the timing, the placement and the floats;
 * a source only says which elements point where.
 */
export class Previews extends Service {
  static inject = ['workspace']

  private sources: PreviewSource[] = []

  constructor(ctx: Context) {
    super(ctx, 'previews')
  }

  [inspectRegistrations]() {
    return this.sources.map((source) => source.id)
  }

  /** Returns a disposer; unloading the caller also removes it. */
  register(source: PreviewSource): () => void {
    return this.ctx.effect(() => {
      this.sources = [...this.sources, source]
      return () => (this.sources = this.sources.filter((other) => other !== source))
    }, `previews.register(${source.id})`) as () => void
  }

  /** Watch the pointer in a document, for the client shell. Returns a function that stops. */
  attach(doc: Document): () => void {
    const workspace = this.ctx.workspace
    const view = doc.defaultView!
    let timer: ReturnType<typeof setTimeout> | undefined
    let hovered: Element | null = null
    let shown: { id: string; trigger: Element } | undefined

    const closeUnlessHeld = (id: string) => {
      const float = workspace.floats.getSnapshot().find((candidate) => candidate.id === id)
      if (!float || float.kept) return
      if (doc.querySelector(`[data-float="${id}"]:hover`)) return
      // a preview that covered what opened it for a moment did not take the pointer away
      if (shown?.id === id && shown.trigger.isConnected && shown.trigger.matches(':hover')) return
      workspace.closeFloat(id)
    }
    /** The element under the pointer that has a preview, and how to find its address. */
    const triggerOf = (target: Element | null): { element: Element; source?: PreviewSource } | undefined => {
      if (!target?.closest) return undefined
      for (const source of this.sources) {
        const element = target.closest(source.selector)
        if (element) return { element, source }
      }
      const element = target.closest('[data-preview]')
      return element ? { element } : undefined
    }

    // where the pointer last moved to: a page changing under a resting pointer is not a hover
    let at: { x: number; y: number } | undefined
    const onMove = (event: MouseEvent) => {
      at = { x: event.clientX, y: event.clientY }
    }

    const onOver = (event: MouseEvent) => {
      if (at && at.x === event.clientX && at.y === event.clientY) return
      const trigger = triggerOf(event.target as Element | null)
      if ((trigger?.element ?? null) === hovered) return
      hovered = trigger?.element ?? null
      clearTimeout(timer)
      if (!trigger) return
      const { element, source } = trigger
      timer = setTimeout(() => {
        const around = addressAround(element)
        void Promise.resolve(source ? source.resolve(element, around) : (element.getAttribute('data-preview') ?? undefined)).then(
          (address) => {
            if (!address || hovered !== element || !element.isConnected) return
            const box = element.getBoundingClientRect()
            if (shown) closeUnlessHeld(shown.id)
            const x = Math.max(8, Math.min(box.left, view.innerWidth - 396))
            shown = { id: workspace.float(address, { x, y: box.bottom + 6, above: box.top }), trigger: element }
          },
          (error: unknown) => this.ctx.logger('previews').warn(error),
        )
      }, PREVIEW_DELAY)
    }

    // pressing a key or a button is doing something else, such as following the link
    const onPress = () => {
      hovered = null
      clearTimeout(timer)
    }

    const onOut = (event: MouseEvent) => {
      const float = (event.target as Element | null)?.closest?.<HTMLElement>('[data-float]')
      if (float && !float.contains(event.relatedTarget as Node | null)) {
        const id = float.dataset.float!
        setTimeout(() => closeUnlessHeld(id), LEAVE_GRACE)
      }
      const trigger = triggerOf(event.target as Element | null)
      if (!trigger || trigger.element.contains(event.relatedTarget as Node | null)) return
      hovered = null
      clearTimeout(timer)
      const open = shown
      if (open?.trigger === trigger.element) setTimeout(() => closeUnlessHeld(open.id), LEAVE_GRACE)
    }

    doc.addEventListener('mouseover', onOver)
    doc.addEventListener('mouseout', onOut)
    doc.addEventListener('mousemove', onMove)
    doc.addEventListener('pointerdown', onPress, true)
    doc.addEventListener('keydown', onPress, true)
    return () => {
      clearTimeout(timer)
      doc.removeEventListener('mouseover', onOver)
      doc.removeEventListener('mouseout', onOut)
      doc.removeEventListener('mousemove', onMove)
      doc.removeEventListener('pointerdown', onPress, true)
      doc.removeEventListener('keydown', onPress, true)
    }
  }
}
