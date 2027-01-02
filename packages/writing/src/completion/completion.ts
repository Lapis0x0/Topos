import { completionStatus } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { Prec, type Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { matchesHotkey } from '@topos/core/client'
import type { Context } from '@topos/cordis'
import { readConfig, type WritingConfig } from '../config.ts'
import { titleOf } from '../editors.ts'
import { ModelError, type TextRequest } from '@topos/models/client'
import { modelsFor, tellFailure } from '../notices.ts'
import { onBareIndentOfCode, outdentsAt } from './outdent.ts'
import { CANDIDATES, completionSystemPrompt, completionUserMessage, splitCandidates, splitContext } from './prompt.ts'
import type { Suggestion, Suggestions } from './suggestions.ts'
import { matchTrigger } from './triggers.ts'

/** The action that asks for a completion, and the key it comes with. */
export const COMPLETE = 'writing.complete'
export const COMPLETE_HOTKEY = 'Shift+Tab'

/** A note with less than this before the caret says too little to go by, unless the person asks. */
const MIN_CONTEXT = 5
/** Rules look no further back than this. */
const TRIGGER_WINDOW = 2000

/** The model took too long and had shown nothing yet. */
class TimedOut extends ModelError {
  constructor() {
    super('timeout', 'nothing came in time')
  }
}

/** Tab completion: asks the model what comes next at the caret, when the person presses the key, and by rules or after a pause if those are on. */
export class Completion {
  private timer?: ReturnType<typeof setTimeout>
  private lastIdle = 0

  constructor(
    private readonly ctx: Context,
    private readonly suggestions: Suggestions,
  ) {}

  /** Ask for a completion at the caret of `view`. Returns whether the place takes one. */
  request(view: EditorView): boolean {
    const { state } = view
    if (!this.config().completionEnabled || state.readOnly || view.composing || !state.selection.main.empty) return false
    clearTimeout(this.timer)
    void this.run(view, { asked: true })
    return true
  }

  dispose(): void {
    clearTimeout(this.timer)
  }

  extension(): Extension {
    return [
      Prec.highest(keymap.of([{ any: (view, event) => this.handleKey(view, event) }])),
      EditorView.updateListener.of((update) => {
        if (update.focusChanged && !update.view.hasFocus) clearTimeout(this.timer)
        // while a word is being composed the text is not what it will be: `compositionend` comes back to it
        if (update.docChanged && !update.view.composing) this.edited(update.view)
      }),
      EditorView.domEventHandlers({
        compositionend: (_, view) => {
          setTimeout(() => this.edited(view))
        },
      }),
    ]
  }

  private config(): WritingConfig {
    return readConfig(this.ctx)
  }

  private handleKey(view: EditorView, event: KeyboardEvent): boolean {
    if (event.isComposing || event.keyCode === 229) return false
    const action = this.ctx.actions.get(COMPLETE)
    const hotkey = action && this.ctx.actions.hotkeyOf(action)
    if (!hotkey || !matchesHotkey(event, hotkey)) return false
    if (event.key === 'Tab') {
      if (this.ready(view) && onBareIndentOfCode(view.state)) {
        // what comes goes after all of the indentation
        const { head } = view.state.selection.main
        const { to } = view.state.doc.lineAt(head)
        if (head !== to) view.dispatch({ selection: { anchor: to } })
      }
      // the keys that indent go on doing so where they do something
      else if (this.indents(view)) return false
    }
    return this.request(view)
  }

  /** Whether a completion can be had here, rather than only asked for. */
  private ready({ state }: EditorView): boolean {
    return (
      this.config().completionEnabled &&
      !state.readOnly &&
      completionStatus(state) !== 'active' &&
      this.ctx.models.resolve('completion') !== null
    )
  }

  private indents({ state }: EditorView): boolean {
    if (completionStatus(state) === 'active') return true
    const { head } = state.selection.main
    const line = state.doc.lineAt(head)
    if (outdentsAt(line.text.slice(0, head - line.from))) return true
    for (let node = syntaxTree(state).resolveInner(head, -1); node.parent; node = node.parent) if (node.name === 'Table') return true
    return false
  }

  private edited(view: EditorView): void {
    clearTimeout(this.timer)
    const config = this.config()
    const ruled = config.triggers.some(({ enabled }) => enabled)
    if (!config.completionEnabled || (!ruled && !config.idleEnabled) || !view.hasFocus || !view.state.selection.main.empty) return
    const { head } = view.state.selection.main
    const match = ruled ? matchTrigger(config.triggers, view.state.sliceDoc(Math.max(0, head - TRIGGER_WINDOW), head)) : null
    const cooling = () => Date.now() - this.lastIdle < config.idleCooldownMs
    if (!match && (!config.idleEnabled || cooling())) return
    this.timer = setTimeout(
      () => {
        const { main } = view.state.selection
        if (!view.hasFocus || view.composing || completionStatus(view.state) === 'active' || !main.empty || main.head !== head) return
        if (!match) this.lastIdle = Date.now()
        void this.run(view, { asked: false, replaceLength: match?.replaceLength })
      },
      match ? config.triggerDelayMs : config.idleDelayMs,
    )
  }

  private async run(view: EditorView, { asked, replaceLength }: { asked: boolean; replaceLength?: number | null }): Promise<void> {
    const config = this.config()
    const { doc, selection } = view.state
    const at = selection.main.head
    const reach = splitContext(config.completionContext)
    const before = doc.sliceString(Math.max(0, at - reach.before), at)
    if (!asked && (before.trim().length < MIN_CONTEXT || !this.ctx.models.resolve('completion'))) return
    const models = modelsFor(this.ctx, 'completion')
    if (!models) return
    replaceLength ??= matchTrigger(config.triggers, before.slice(-TRIGGER_WINDOW))?.replaceLength ?? null
    const from = at - (replaceLength ?? 0)
    const request: TextRequest = {
      model: 'completion',
      reasoning: config.completionReasoning,
      system: completionSystemPrompt(config.completionLength, config.completionConstraints),
      messages: [
        {
          role: 'user',
          content: completionUserMessage(
            titleOf(view),
            before,
            doc.sliceString(at, at + reach.after),
            replaceLength === null ? null : doc.sliceString(from, at),
          ),
        },
      ],
    }
    const suggestion = this.suggestions.offer(view, { from, candidates: CANDIDATES })
    const receive = () => this.receive(models.stream.bind(models), request, suggestion, before, config.completionTimeoutMs)
    try {
      await receive().catch((error: unknown) => {
        // once more, unless something has been shown: then it would be taken back from under the person's eyes
        if (error instanceof TimedOut) return receive()
        throw error
      })
      const empty = suggestion.candidates.every(({ text }) => !text)
      // finishing takes an empty one away, as the person does by turning it down
      const wanted = asked && !suggestion.request.signal.aborted
      this.suggestions.finish(suggestion)
      if (wanted && empty) this.ctx.notifications.show({ message: this.ctx.i18n.t('writing.completion.empty') })
    } catch (error) {
      if (suggestion.request.signal.aborted) return
      this.suggestions.finish(suggestion, true)
      if (asked) tellFailure(this.ctx, error)
      else this.ctx.logger('writing').warn(error)
    }
  }

  /** One request, shown as it comes. Ends early when the suggestion is dismissed. */
  private async receive(
    stream: (request: TextRequest) => AsyncIterable<string>,
    request: TextRequest,
    suggestion: Suggestion,
    before: string,
    timeout: number,
  ): Promise<void> {
    const { signal: dismissed } = suggestion.request
    const late = new AbortController()
    const signal = AbortSignal.any([dismissed, late.signal])
    const timer = setTimeout(() => late.abort(), timeout)
    const shown = () => suggestion.candidates.some(({ text }) => text)
    let received = ''
    try {
      for await (const text of stream({ ...request, signal })) {
        if (signal.aborted) break
        received += text
        this.suggestions.update(suggestion, splitCandidates(received, before))
      }
    } catch (error) {
      if (!signal.aborted) throw error
    } finally {
      clearTimeout(timer)
    }
    if (late.signal.aborted && !dismissed.aborted && !shown()) throw new TimedOut()
  }
}
