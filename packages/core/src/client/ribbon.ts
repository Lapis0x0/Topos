/** The vault configuration namespace of the ribbon. */
export const RIBBON_CONFIG = 'ribbon'

export interface RibbonConfig {
  shown: boolean
  /** Action ids from the top down. Those not named come after, as registered. */
  order: readonly string[]
  /** Actions the person took off the ribbon. */
  hidden: readonly string[]
}

const ids = (value: unknown): string[] => (Array.isArray(value) ? value.filter((id) => typeof id === 'string') : [])

export function readRibbon(values: Readonly<Record<string, unknown>>): RibbonConfig {
  return { shown: values.shown !== false, order: ids(values.order), hidden: ids(values.hidden) }
}

/** `available` in the person's order. */
export function arrange(available: readonly string[], order: readonly string[]): string[] {
  return [...order.filter((id) => available.includes(id)), ...available.filter((id) => !order.includes(id))]
}

/**
 * The order to save after `visible` was rearranged. Ids that are not visible,
 * hidden ones and those of plugins switched off, keep their places.
 */
export function mergeOrder(order: readonly string[], visible: readonly string[]): string[] {
  const next = [...visible]
  const all = [...order, ...visible.filter((id) => !order.includes(id))]
  return all.map((id) => (visible.includes(id) ? next.shift()! : id))
}
