import { StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'

export type CandidateStatus = 'pending' | 'generating' | 'complete' | 'interrupted'

/** What stands at the caret while something is being written for it. */
export interface Display {
  at: number
  text: string
  /** One dot each; none for a text with no alternatives. */
  statuses: readonly CandidateStatus[]
  selected: number
  /** Show which dot is the chosen one: once the person has gone through them. */
  marked: boolean
  /** Said after the text: how to switch, and which of how many this is. */
  hint?: string
  /** Said in place of the text until there is some. */
  waiting?: string
}

export const setDisplay = StateEffect.define<Display | null>()

export const SUGGESTION = 'topos-writing-suggestion'

class Suggestion extends WidgetType {
  constructor(private readonly display: Display) {
    super()
  }

  override eq({ display: other }: Suggestion) {
    const { display } = this
    return (
      display.text === other.text &&
      display.selected === other.selected &&
      display.marked === other.marked &&
      display.hint === other.hint &&
      display.waiting === other.waiting &&
      display.statuses.join() === other.statuses.join()
    )
  }

  /** In place, not anew: the text grows many times a second, and a new element would make it flicker. */
  override updateDOM(dom: HTMLElement): boolean {
    if (!dom.classList.contains(SUGGESTION)) return false
    const rail = dom.querySelector('[data-part="status"]')
    if ((rail?.children.length ?? 0) !== this.display.statuses.length) return false
    this.fill(dom)
    return true
  }

  override toDOM(): HTMLElement {
    const dom = document.createElement('span')
    dom.className = SUGGESTION
    if (this.display.statuses.length > 0) {
      const rail = document.createElement('span')
      rail.dataset.part = 'status'
      rail.setAttribute('aria-hidden', 'true')
      rail.append(...this.display.statuses.map(() => document.createElement('span')))
      dom.append(rail)
    }
    this.fill(dom)
    return dom
  }

  override ignoreEvent() {
    return true
  }

  private fill(dom: HTMLElement) {
    const { statuses, selected, marked, text, hint, waiting } = this.display
    const dots = dom.querySelector('[data-part="status"]')?.children
    statuses.forEach((status, index) => {
      const dot = dots![index] as HTMLElement
      if (dot.dataset.status !== status) dot.dataset.status = status
      dot.toggleAttribute('data-selected', marked && index === selected)
    })
    const part = (name: string, content: string | undefined) => {
      let element = dom.querySelector<HTMLElement>(`[data-part="${name}"]`)
      if (!content) return element?.remove()
      if (!element) {
        element = document.createElement('span')
        element.dataset.part = name
        dom.insertBefore(element, name === 'hint' ? null : dom.querySelector('[data-part="hint"]'))
      }
      if (element.textContent !== content) element.textContent = content
    }
    part('waiting', text ? undefined : waiting)
    part('text', text)
    part('hint', hint)
  }
}

/** Gone with any change to the text, so that typing never waits for it to be taken away. */
export const displayField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    if (transaction.docChanged) return Decoration.none
    for (const effect of transaction.effects)
      if (effect.is(setDisplay))
        value = effect.value
          ? Decoration.set([Decoration.widget({ widget: new Suggestion(effect.value), side: 1 }).range(effect.value.at)])
          : Decoration.none
    return value
  },
  provide: (field) => EditorView.decorations.from(field),
})
