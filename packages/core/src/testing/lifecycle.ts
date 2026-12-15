import type { Context } from '@topos/cordis'
import { inspectRegistrations, type Inspectable } from '../shared/inspect.ts'

/**
 * What is registered on `ctx` right now: the number of listeners per event,
 * plus the registrations every inspectable service reports. Comparing two
 * snapshots shows exactly what a plugin added or forgot to remove.
 */
export function registrationSnapshot(ctx: Context): Record<string, unknown> {
  const snapshot: Record<string, unknown> = {}
  const hooks = (ctx.events as unknown as { _hooks: Record<string | symbol, unknown[]> })._hooks
  for (const name of Reflect.ownKeys(hooks)) {
    const count = hooks[name]?.length ?? 0
    if (count) snapshot[`event:${name.toString()}`] = count
  }
  for (const name of SERVICES) {
    const service = ctx.get(name, false) as Partial<Inspectable> | undefined
    const inspect = service?.[inspectRegistrations]
    if (typeof inspect === 'function') snapshot[`service:${name}`] = inspect.call(service)
  }
  return snapshot
}

const SERVICES = [
  'rpc',
  'remote',
  'i18n',
  'addresses',
  'decorations',
  'views',
  'sidebar',
  'markdown',
  'markdownHost',
  'metadata',
  'commands',
]

/**
 * Load `plugin` on `ctx`, wait for it, unload it, and return the
 * registration snapshots before loading, while loaded and after unloading.
 * The "after" snapshot must equal the "before" one for a plugin that undoes
 * everything it registered.
 */
export async function loadAndUnload(
  ctx: Context,
  plugin: (ctx: Context, config: never) => void,
  config?: unknown,
): Promise<{ before: Record<string, unknown>; loaded: Record<string, unknown>; after: Record<string, unknown> }> {
  const before = registrationSnapshot(ctx)
  const fiber = ctx.use(plugin as (ctx: Context, config: unknown) => void, config)
  await fiber
  const loaded = registrationSnapshot(ctx)
  await fiber.dispose()
  const after = registrationSnapshot(ctx)
  return { before, loaded, after }
}
