import { Service, type Context } from '@topos/cordis'
import { inspectRegistrations } from '../shared/index.ts'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    i18n: I18n
  }
}

export const LOCALES = ['en', 'zh'] as const
export type Locale = (typeof LOCALES)[number]

/** One plugin's messages, by locale. English is the fallback, so it should be complete. */
export type Messages = Partial<Record<Locale, Record<string, string>>>

/** The locale the browser prefers, reduced to the ones Topos ships. */
export function detectLocale(languages: readonly string[] = globalThis.navigator?.languages ?? []): Locale {
  return languages.some((language) => language.toLowerCase().startsWith('zh')) ? 'zh' : 'en'
}

/** Look `key` up in `messages` for `locale`, falling back to English, then to the key itself; `{name}` is replaced from `params`. */
export function translate(messages: readonly Messages[], locale: Locale, key: string, params?: Record<string, string | number>): string {
  let text: string | undefined
  for (const candidate of [locale, 'en'] as const) {
    for (let i = messages.length - 1; i >= 0 && text === undefined; i--) text = messages[i]![candidate]?.[key]
    if (text !== undefined) break
  }
  text ??= key
  return params ? text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match)) : text
}

/** `I18n.t`, or the same for one locale. */
export type Translate = (key: string, params?: Record<string, string | number>) => string

export interface I18nConfig {
  /** Force a locale instead of following the browser. */
  locale?: Locale
}

/**
 * User-visible text (`ctx.i18n`). Every plugin registers its messages with
 * `define` and reads them with `t`, which resolves the locale at call time,
 * never caching a translator bound to an old locale.
 */
export class I18n extends Service {
  readonly locale: Observable<Locale>
  private messages: Messages[] = []
  /** Bumps whenever messages or the locale change, for React to re-render. */
  readonly version = new Observable(0)

  constructor(ctx: Context, config: I18nConfig = {}) {
    super(ctx, 'i18n')
    this.locale = new Observable(config.locale ?? detectLocale())
    this.locale.subscribe(() => this.version.set(this.version.getSnapshot() + 1))
  }

  [inspectRegistrations]() {
    return this.messages.length
  }

  /** Register messages. Returns a disposer; unloading the caller also removes them. */
  define(messages: Messages): () => void {
    return this.ctx.effect(() => {
      this.messages = [...this.messages, messages]
      this.version.set(this.version.getSnapshot() + 1)
      return () => {
        this.messages = this.messages.filter((m) => m !== messages)
        this.version.set(this.version.getSnapshot() + 1)
      }
    }, 'i18n.define') as () => void
  }

  /** The message `key` in the current locale. */
  t(key: string, params?: Record<string, string | number>): string {
    return translate(this.messages, this.locale.getSnapshot(), key, params)
  }

  /** `t` for a locale that need not be the current one. */
  in(locale: Locale): Translate {
    return (key, params) => translate(this.messages, locale, key, params)
  }
}
