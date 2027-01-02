import type { Context } from '@topos/cordis'
import { PageStatus } from '../layout/PageShell.tsx'
import type { OptionalPlugin } from '../plugins.ts'
import { useObservable, useT } from '../ui/hooks.ts'

/** A text with the name of a plugin in it, set apart from Chinese around it as Latin letters are. */
export const naming = (t: ReturnType<typeof useT>, key: string, plugin: OptionalPlugin, params: Record<string, string> = {}): string =>
  t(key, { plugin: plugin.title(), ...params }).replace(/(?<=\p{Script=Han})(?=[A-Za-z0-9])|(?<=[A-Za-z0-9])(?=\p{Script=Han})/gu, ' ')

/**
 * Why what `plugin` shows is not there and the way to it; undefined while it
 * is on its way. Without a plugin there is nothing to say either.
 */
export function usePluginAbsence(ctx: Context, plugin: OptionalPlugin | undefined) {
  const t = useT(ctx)
  const state = useObservable(ctx.plugins.states).get(plugin?.id ?? '')
  if (!plugin || (state !== 'off' && state !== 'failed')) return undefined
  const failed = state === 'failed'
  return {
    message: naming(t, failed ? 'core.placeholder.failed' : 'core.placeholder.off', plugin),
    action: {
      label: failed ? t('core.plugins.retry') : naming(t, 'core.plugins.enable', plugin),
      run: () => (failed ? ctx.plugins.retry(plugin.id) : void ctx.plugins.setEnabled(plugin.id, true)),
    },
  }
}

/** In place of a page that is `plugin`'s, while that one is off, failed or on its way. */
export function PluginAbsent({ ctx, plugin }: { ctx: Context; plugin: OptionalPlugin }) {
  const absence = usePluginAbsence(ctx, plugin)
  if (!absence) return <PageStatus status="loading" />
  return <PageStatus status="empty" icon={plugin.icon} title={absence.message} action={absence.action} />
}
