import type { Context } from '@topos/cordis'
import { composerOf } from '../agent.ts'
import { readConfig, WRITING_CONFIG } from '../config.ts'
import { activeEditor } from '../editors.ts'
import { reference, type QuickAsk } from '../quick-ask/quick-ask.ts'
import type { Rewrites } from '../rewrite/rewrites.ts'
import { selectionActions, usableActions } from './actions.ts'
import { pick } from './picked.ts'
import type { SelectionHandlers } from './toolbar.ts'

/** What the actions on a selection do. */
export function selectionHandlers(ctx: Context, quickAsk: QuickAsk, rewrites: Rewrites): SelectionHandlers {
  return {
    act({ mode, instruction, askInstruction }, picked) {
      if (mode === 'rewrite') {
        if (instruction && !askInstruction) rewrites.rewrite(picked, instruction)
        else quickAsk.show(picked.view, { picked, mode: 'rewrite' })
      } else if (mode === 'ask') quickAsk.show(picked.view, { picked, mode: 'ask', prompt: instruction || undefined })
      else composerOf(ctx)?.compose({ text: instruction || undefined, selection: reference(picked), send: mode === 'chat-send' })
    },
    adjustLength: (picked, drag) => rewrites.adjustLength(picked, drag),
  }
}

/** Every action is a command too, so that it can have a key of its own. They follow the settings. */
export function selectionCommands(ctx: Context, handlers: SelectionHandlers): void {
  const registered = new Map<string, () => void>()
  const sync = () => {
    const wanted = new Set(readConfig(ctx).selectionEnabled ? selectionActions(ctx).map(({ id }) => id) : [])
    for (const [id, dispose] of registered)
      if (!wanted.has(id)) {
        dispose()
        registered.delete(id)
      }
    const current = () => {
      const view = activeEditor(ctx)
      return view && pick(view)
    }
    for (const id of wanted) {
      if (registered.has(id)) continue
      const action = (readOnly: boolean) => usableActions(ctx, readOnly).find((candidate) => candidate.id === id)
      registered.set(
        id,
        ctx.actions.register({
          id: `writing.selection.${id}`,
          title: () =>
            ctx.i18n.t('writing.command.selection', { name: selectionActions(ctx).find((candidate) => candidate.id === id)?.label ?? id }),
          group: 'edit',
          available: () => {
            const picked = current()
            return !!picked && action(!picked.editable) !== undefined
          },
          run: () => {
            const picked = current()
            const chosen = picked && action(!picked.editable)
            if (picked && chosen) handlers.act(chosen, picked)
          },
        }),
      )
    }
  }
  sync()
  ctx.effect(() => ctx.config.values(WRITING_CONFIG).subscribe(sync), 'writing: the commands follow the settings')
}
