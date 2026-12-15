/**
 * The cascade layers of Topos stylesheets, weakest first, as `styles.css`
 * declares them. A stylesheet puts its rules in one of these with
 * `@layer <name> { … }`; user CSS snippets stay unlayered so they win.
 */
export const LAYER_ORDER = ['reset', 'tokens', 'controls', 'views', 'theme'] as const

export type Layer = (typeof LAYER_ORDER)[number]
