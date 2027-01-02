import type { Context } from '@topos/cordis'
import type { Translate } from '../contexts/language-context.tsx'

/** The chat's words, as its components ask for them: by key, with what to say when there is none. */
export const translate =
  (ctx: Context): Translate =>
  (key, fallback) => {
    const full = `agent.${key}`
    const text = ctx.i18n.t(full)
    return text === full ? (fallback ?? key) : text
  }
