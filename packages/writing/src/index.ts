import type {} from '@topos/markdown/client'
import type { Context } from '@topos/cordis'
import { settingsAddress } from '@topos/core/client'
import { Completion, COMPLETE, COMPLETE_HOTKEY } from './completion/completion.ts'
import { Suggestions } from './completion/suggestions.ts'
import { readConfig, WRITING_CONFIG } from './config.ts'
import { activeEditor } from './editors.ts'
import { writingMessages } from './i18n/index.ts'
import { OPEN_MODELS } from './notices.ts'
import { continueWriting } from './quick-ask/continue.ts'
import { QuickAsk } from './quick-ask/quick-ask.ts'
import { Rewrites } from './rewrite/rewrites.ts'
import { selectionCommands, selectionHandlers } from './selection/commands.ts'
import { selectionToolbar } from './selection/toolbar.ts'

import { WritingSettings } from './settings/WritingSettings.tsx'

/** Writing with a model inside the editor, of notes and of the cards of a whiteboard. */
export function writingClient(ctx: Context) {
  ctx.i18n.define(writingMessages)
  // read before the first key needs it
  void ctx.config.ready(WRITING_CONFIG)
  const suggestions = new Suggestions(ctx)
  const completion = new Completion(ctx, suggestions)
  ctx.effect(() => () => completion.dispose(), 'writing.completion')
  const rewrites = new Rewrites(ctx)
  const quickAsk = new QuickAsk(ctx, suggestions, rewrites)
  const handlers = selectionHandlers(ctx, quickAsk, rewrites)
  selectionCommands(ctx, handlers)

  const writable = () => activeEditor(ctx)?.state.readOnly === false
  ctx.actions.register({
    id: COMPLETE,
    title: () => ctx.i18n.t('writing.command.complete'),
    group: 'edit',
    hotkey: COMPLETE_HOTKEY,
    available: () => readConfig(ctx).completionEnabled && writable(),
    run: () => {
      const view = activeEditor(ctx)
      if (!view) return
      view.focus()
      completion.request(view)
    },
  })
  ctx.actions.register({
    id: 'writing.ask',
    title: () => ctx.i18n.t('writing.command.ask'),
    group: 'edit',
    available: () => readConfig(ctx).quickAskEnabled && activeEditor(ctx) !== undefined,
    run: () => {
      const view = activeEditor(ctx)
      if (view) quickAsk.show(view)
    },
  })
  ctx.actions.register({
    id: 'writing.continue',
    title: () => ctx.i18n.t('writing.command.continue'),
    group: 'edit',
    available: writable,
    run: () => {
      const view = activeEditor(ctx)
      if (view) void continueWriting(ctx, suggestions, view, '')
    },
  })
  ctx.actions.register({
    id: OPEN_MODELS,
    title: () => ctx.i18n.t('writing.command.models'),
    group: 'open',
    run: () => void ctx.workspace.openModal(settingsAddress('ai/models')),
  })
  ctx.settings.register({ id: 'ai/writing', title: () => ctx.i18n.t('writing.settings.title'), component: WritingSettings, order: 20 })
  ctx.markdown.registerSyntax({
    id: 'writing',
    extensions: [
      suggestions.extension(),
      completion.extension(),
      rewrites.extension(),
      quickAsk.extension(),
      selectionToolbar(ctx, handlers),
    ],
  })
}
writingClient.inject = ['actions', 'config', 'i18n', 'markdown', 'models', 'notifications', 'settings', 'workspace']
