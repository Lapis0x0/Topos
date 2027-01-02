import type { Messages } from '@topos/core/client'
import { en } from './en.ts'
import { zh } from './zh.ts'

const prefixed = (texts: Record<string, string>) => Object.fromEntries(Object.entries(texts).map(([key, text]) => [`writing.${key}`, text]))

export const writingMessages: Messages = { en: prefixed(en), zh: prefixed(zh) }
