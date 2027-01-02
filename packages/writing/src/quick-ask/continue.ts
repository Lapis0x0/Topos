import type { EditorView } from '@codemirror/view'
import type { Context } from '@topos/cordis'
import type { Suggestions } from '../completion/suggestions.ts'
import { titleOf } from '../editors.ts'
import { modelsFor, tellFailure } from '../notices.ts'
import { CONTINUE_CONTEXT, continuePrompt } from './prompt.ts'

/** Write on from the caret, or from the end of the selection, as gray text for the person to take. */
export async function continueWriting(ctx: Context, suggestions: Suggestions, view: EditorView, instruction: string): Promise<void> {
  const { main } = view.state.selection
  const models = modelsFor(ctx, 'writing')
  if (!models || view.state.readOnly) return
  const context = main.empty
    ? view.state.sliceDoc(Math.max(0, main.head - CONTINUE_CONTEXT), main.head)
    : view.state.sliceDoc(main.from, main.to)
  if (!main.empty) view.dispatch({ selection: { anchor: main.to } })
  view.focus()
  const suggestion = suggestions.offer(view, { candidates: 1, waiting: ctx.i18n.t('writing.thinking') })
  const { signal } = suggestion.request
  let text = ''
  try {
    const request = {
      model: 'writing' as const,
      ...continuePrompt(titleOf(view), context.slice(-CONTINUE_CONTEXT), instruction.trim()),
      signal,
    }
    for await (const piece of models.stream(request)) {
      if (signal.aborted) return
      text += piece
      suggestions.update(suggestion, [text])
    }
    if (!signal.aborted && !text.trim()) ctx.notifications.show({ message: ctx.i18n.t('writing.completion.empty') })
  } catch (error) {
    if (!signal.aborted) tellFailure(ctx, error)
  } finally {
    suggestions.finish(suggestion)
  }
}
