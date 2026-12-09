import type { Context } from '@topos/cordis'

const shadow = Symbol.for('cordis.shadow')

/**
 * The calling plugin's own context, from inside a service method.
 *
 * In a service method reached through `ctx.someService`, `this.ctx` is the
 * caller's context wrapped so that property access is checked against the
 * service's own `inject` list. A registry that stores a context for later use
 * (a view rendered in its plugin's context, say) needs the caller's context
 * itself, whose `inject` list is the plugin's.
 */
export function callerContext(ctx: Context): Context {
  return Object.hasOwn(ctx, shadow) ? (Object.getPrototypeOf(ctx) as Context) : ctx
}
