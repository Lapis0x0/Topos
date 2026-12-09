/**
 * Registries implement this symbol to describe what is currently registered
 * on them. Tests compare these descriptions before a plugin loads and after it
 * unloads: anything left over is a registration that was not undone.
 */
export const inspectRegistrations: unique symbol = Symbol.for('topos.inspectRegistrations')

export interface Inspectable {
  [inspectRegistrations](): unknown
}
