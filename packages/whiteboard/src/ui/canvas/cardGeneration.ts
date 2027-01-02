// An empty text card offers a few one-click instructions, and clicking one
// has a model write straight into that card.
//
//   - **Empty**, while it is the card the person is on (selected alone, or
//     being edited), its body holds a placeholder line whose instruction words
//     can be pressed. The first character typed takes them away. An open
//     editor does not: a card made by dragging an arrow opens its editor at
//     once, and dragging an arrow is how one asks about a card.
//   - **Being written**, the body holds a status line and the text as it
//     arrives. None of it is on the board until the run ends; then it lands in
//     one change, so one undo takes back the whole of it.
//
// Until it lands, the text is nobody's but this class's: it is not in what the
// board saves, so that a file changed meanwhile is never merged with half an
// answer. Whoever writes into the card first has it, and the run gives way
// (`yieldCards`). The stream's element is kept here rather than by the card,
// whose own are built again whenever anything else about it changes.

import { buildCardContext, cardSourceIds } from '../../domain/cardContext.ts'
import { type CardInstruction, cardGenerationSystemPrompt, cardInstructions } from '../../domain/cardInstructions.ts'
import type { Board, BoardNode, NodeId } from '../../domain/fileFormat.ts'
import type { BoardHost } from '../../platform/types.ts'
import { resolveCardContextNotes } from '../cardContextNotes.ts'

const CHIPS_CLASS = 'topos-whiteboard-card-chips'
const STREAM_CLASS = 'topos-whiteboard-card-stream'

export type CardGenerationCallbacks = Readonly<{
  getBoard: () => Board
  getNode: (id: NodeId) => BoardNode | undefined
  getSourcePath: () => string
  /** The card's body element, or null when it is not mounted. */
  getBody: (id: NodeId) => HTMLElement | null
  /** False on a board that cannot be edited or is drawn as an overview. */
  isAvailable: () => boolean
  /** True for the lone selected card. */
  isFocused: (id: NodeId) => boolean
  /** The text in the card's open editor, or null when it is not the card being edited. */
  editingText: (id: NodeId) => string | null
  /** Empties the card's body for the stream and keeps the card mounted. False when the card cannot take a run. */
  beginGeneration: (id: NodeId) => boolean
  /**
   * Gives the card back: commits `text` as its content in one history step
   * (empty text commits nothing), shows its ordinary content, and opens the
   * editor when the run ended because the person asked to type.
   */
  endGeneration: (id: NodeId, text: string, options: { edit: boolean }) => void
  reportError: (stage: string, error: unknown) => void
}>

type Generation = {
  readonly nodeId: NodeId
  readonly controller: AbortController
  readonly el: HTMLElement
  readonly labelEl: HTMLElement
  readonly textNode: Text
  text: string
  /** The run has been handed back; whatever still arrives is late. */
  settled: boolean
}

const isEmptyText = (node: BoardNode | undefined) => node?.type === 'text' && node.text.trim() === ''

export class CardGeneration {
  private readonly generations = new Map<NodeId, Generation>()

  constructor(
    private readonly host: BoardHost,
    private readonly callbacks: CardGenerationCallbacks,
  ) {}

  isGenerating(id: NodeId): boolean {
    return this.generations.has(id)
  }

  /**
   * Puts in the card's body what belongs there — the text on its way, or the
   * instructions — or takes it away. Called from the one content path every
   * card state goes through (`CardRenderer.renderCardPreview`).
   */
  syncCard(id: NodeId): void {
    const body = this.callbacks.getBody(id)
    if (!body) return
    const generation = this.generations.get(id)
    if (generation) {
      if (generation.el.parentElement !== body) body.replaceChildren(generation.el)
      return
    }
    const existing = body.querySelector<HTMLElement>(`:scope > .${CHIPS_CLASS}`)
    if (!this.wantsChips(id)) {
      existing?.remove()
      return
    }
    const instructions = cardInstructions(cardSourceIds(this.callbacks.getBoard(), id).length > 0)
    // an arrow reaching the card, or taken from it, changes which ones it offers
    const signature = instructions.map(({ key }) => key).join()
    if (existing?.dataset.instructions === signature) return
    existing?.remove()
    body.append(this.buildChips(body.ownerDocument, id, instructions, signature))
  }

  /** Whether a card offers its instructions now: they are in its DOM, so it has one (canvas.ts's `gpuDraws`). */
  wantsChips(id: NodeId): boolean {
    if (!this.host.writer.isAvailable() || !this.callbacks.isAvailable() || this.generations.has(id)) return false
    const node = this.callbacks.getNode(id)
    // bare text is something being written by hand
    if (node?.type !== 'text' || node.plain === true) return false
    // an open editor is the card's content, with the keystrokes the board has not been told of
    const editing = this.callbacks.editingText(id)
    if (editing === null && !this.callbacks.isFocused(id)) return false
    return (editing ?? node.text).trim() === ''
  }

  /** Ends the runs of `ids`, or every one, keeping what has arrived. `edit` opens the editor on it. */
  stop(ids: readonly NodeId[] = [...this.generations.keys()], { edit = false } = {}): void {
    for (const id of ids) {
      const generation = this.generations.get(id)
      if (generation) this.settle(generation, { edit })
    }
  }

  /** What has arrived for a card. */
  textOf(id: NodeId): string {
    return this.generations.get(id)?.text.trim() ?? ''
  }

  /** Ends the run of a card without writing anything. */
  drop(id: NodeId): void {
    const generation = this.generations.get(id)
    if (generation) this.settle(generation, { keep: false })
  }

  /** The board changed by other means: a card that is gone, or has text now, is not written over. */
  yieldCards(): void {
    for (const id of [...this.generations.keys()]) if (!isEmptyText(this.callbacks.getNode(id))) this.drop(id)
  }

  /** Every card is about to be destroyed, with the board it is on: nothing is left to commit to. */
  abandonAll(): void {
    for (const generation of this.generations.values()) {
      generation.settled = true
      generation.controller.abort()
      generation.el.remove()
    }
    this.generations.clear()
  }

  private buildChips(doc: Document, id: NodeId, instructions: readonly CardInstruction[], signature: string): HTMLElement {
    const chips = doc.createElement('div')
    chips.className = CHIPS_CLASS
    chips.dataset.instructions = signature
    const lead = doc.createElement('span')
    lead.textContent = this.host.t('cardAi.hint')
    chips.append(lead)
    for (const [index, instruction] of instructions.entries()) {
      if (index > 0) {
        const separator = doc.createElement('span')
        separator.className = 'topos-whiteboard-card-chip-separator'
        separator.textContent = '·'
        chips.append(separator)
      }
      chips.append(this.buildButton(doc, 'topos-whiteboard-card-chip', instruction.labelKey, () => void this.run(id, instruction)))
    }
    return chips
  }

  /** A button in a card. The press is its own: the board would take hold of the card with it, and the pointer. */
  private buildButton(doc: Document, className: string, labelKey: string, run: () => void): HTMLElement {
    const button = doc.createElement('button')
    button.type = 'button'
    button.className = className
    button.textContent = this.host.t(labelKey)
    for (const type of ['pointerdown', 'dblclick'] as const) button.addEventListener(type, (event) => event.stopPropagation())
    // An open editor must not lose the focus to it: that would commit and draw
    // the card again, and the button would be gone before its click.
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      run()
    })
    return button
  }

  private async run(id: NodeId, instruction: CardInstruction): Promise<void> {
    if (this.generations.has(id) || !this.host.writer.isReady() || !this.callbacks.beginGeneration(id)) return
    const generation = this.mountStream(id)
    const { signal } = generation.controller
    try {
      const noteTexts = await resolveCardContextNotes(this.host, this.callbacks.getBoard(), id)
      if (generation.settled) return
      const context = buildCardContext({ board: this.callbacks.getBoard(), nodeId: id, path: this.callbacks.getSourcePath(), noteTexts })
      generation.labelEl.textContent = this.host.t('cardAi.status.writing')
      const system = cardGenerationSystemPrompt(this.host.t('cardAi.language'))
      for await (const text of this.host.writer.write({ system, prompt: `${context}\n\n---\n\n${instruction.prompt}`, signal })) {
        if (generation.settled) return
        this.appendText(generation, text)
      }
      this.settle(generation)
    } catch (error) {
      if (generation.settled) return
      this.callbacks.reportError('card generation', error)
      const reason = error instanceof Error ? error.message : String(error)
      this.host.ui.notice(this.host.t('cardAi.failed').replace('{reason}', () => reason))
      this.settle(generation)
    }
  }

  private mountStream(nodeId: NodeId): Generation {
    const doc = this.callbacks.getBody(nodeId)!.ownerDocument
    const element = (tag: 'div' | 'span', part: string) => {
      const created = doc.createElement(tag)
      created.className = part ? `${STREAM_CLASS}-${part}` : STREAM_CLASS
      return created
    }
    const el = element('div', '')
    const status = element('div', 'status')
    const labelEl = element('span', 'label')
    labelEl.textContent = this.host.t('cardAi.status.preparing')
    status.append(
      labelEl,
      this.buildButton(doc, `${STREAM_CLASS}-stop`, 'cardAi.stop', () => this.stop([nodeId])),
    )
    const text = element('div', 'text')
    const textNode = doc.createTextNode('')
    text.append(textNode)
    el.append(status, text)
    const generation: Generation = { nodeId, controller: new AbortController(), el, labelEl, textNode, text: '', settled: false }
    this.generations.set(nodeId, generation)
    this.syncCard(nodeId)
    return generation
  }

  /** Grows the text by what arrived rather than writing all of it again. */
  private appendText(generation: Generation, text: string): void {
    generation.text += text
    generation.textNode.appendData(text)
    // once the card is writing itself there is nothing left to say
    if (generation.text.trim() !== '') generation.labelEl.textContent = ''
  }

  private settle(generation: Generation, { edit = false, keep = true } = {}): void {
    if (generation.settled) return
    generation.settled = true
    const { nodeId } = generation
    this.generations.delete(nodeId)
    generation.controller.abort()
    const free = isEmptyText(this.callbacks.getNode(nodeId))
    this.callbacks.endGeneration(nodeId, keep && free ? generation.text.trim() : '', { edit })
  }
}
