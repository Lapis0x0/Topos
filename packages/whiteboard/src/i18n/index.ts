import type { Messages } from '@topos/core/client'
import { en } from './en.ts'
import { zh } from './zh.ts'

interface Tree {
  readonly [key: string]: string | Tree
}

function flatten(tree: Tree, prefix: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') out[`${prefix}.${key}`] = value
    else Object.assign(out, flatten(value, `${prefix}.${key}`))
  }
  return out
}

/** The board's texts for `ctx.i18n`: every key starts with `whiteboard.`. The board's own code asks for them without it (`BoardHost.t`). */
export const whiteboardMessages: Messages = {
  en: flatten(en, 'whiteboard'),
  zh: flatten(zh, 'whiteboard'),
}
