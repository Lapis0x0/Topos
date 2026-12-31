import type { Messages } from '@topos/core/client'
import { en } from './en.ts'
import { zh } from './zh.ts'

const prefixed = (texts: Record<string, string>) => Object.fromEntries(Object.entries(texts).map(([key, text]) => [`agent.${key}`, text]))

/** The chat's texts for `ctx.i18n`. Its components ask for them without the prefix (`useLanguage`). */
export const agentMessages: Messages = { en: prefixed(en), zh: prefixed(zh) }
