import type {} from '@topos/markdown/client'
import type { Context } from '@topos/cordis'
import { settingsAddress } from '@topos/core/client'
import { Completion, COMPLETE, COMPLETE_HOTKEY } from './completion/completion.ts'
import { Suggestions } from './completion/suggestions.ts'
import { WRITING_CONFIG } from './config.ts'
import { activeEditor } from './editors.ts'
import { writingMessages } from './i18n/index.ts'
import { OPEN_MODELS } from './notices.ts'

/** Writing with a model inside the editor, of notes and of the cards of a whiteboard. */
export function writingClient(ctx: Context) {
  ctx.i18n.define(writingMessages)
  // read before the first key needs it
  void ctx.config.ready(WRITING_CONFIG)
  const suggestions = new Suggestions(ctx)
  const completion = new Completion(ctx, suggestions)
  ctx.effect(() => () => completion.dispose(), 'writing.completion')

  ctx.actions.register({
    id: COMPLETE,
    title: () => ctx.i18n.t('writing.command.complete'),
    group: 'edit',
    hotkey: COMPLETE_HOTKEY,
    available: () => activeEditor(ctx)?.state.readOnly === false,
    run: () => {
      const view = activeEditor(ctx)
      if (!view) return
      view.focus()
      completion.request(view)
    },
  })
  ctx.actions.register({
    id: OPEN_MODELS,
    title: () => ctx.i18n.t('writing.command.models'),
    group: 'open',
    run: () => void ctx.workspace.openModal(settingsAddress('models')),
  })
  ctx.markdown.registerSyntax({ id: 'writing', extensions: [suggestions.extension(), completion.extension()] })
}
writingClient.inject = ['actions', 'config', 'i18n', 'markdown', 'notifications', 'workspace']
