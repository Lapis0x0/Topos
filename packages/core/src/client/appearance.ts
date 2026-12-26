/** The vault configuration namespace of how the app looks. */
export const APPEARANCE_CONFIG = 'appearance'

export const SCHEMES = ['auto', 'light', 'dark'] as const
/** Sizes of a note's text, in pixels. */
export const NOTE_SIZES = [14, 15, 16, 17, 18, 20] as const
export const NOTE_WIDTHS = ['normal', 'wide', 'full'] as const

export interface Appearance {
  /** Light or dark; `auto` follows the system. */
  scheme: (typeof SCHEMES)[number]
  noteSize: (typeof NOTE_SIZES)[number]
  /** How wide a note's text runs: in ems, so a larger text keeps its characters per line. */
  noteWidth: (typeof NOTE_WIDTHS)[number]
}

export const DEFAULT_APPEARANCE: Appearance = { scheme: 'auto', noteSize: 16, noteWidth: 'normal' }

const WIDTHS: Record<Appearance['noteWidth'], string | undefined> = { normal: undefined, wide: '54em', full: 'none' }

/** The appearance in a configuration, with the default for whatever is missing or unknown. */
export function readAppearance(values: Readonly<Record<string, unknown>>): Appearance {
  const pick = <T>(allowed: readonly T[], value: unknown, fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback)
  return {
    scheme: pick(SCHEMES, values.scheme, DEFAULT_APPEARANCE.scheme),
    noteSize: pick(NOTE_SIZES, values.noteSize, DEFAULT_APPEARANCE.noteSize),
    noteWidth: pick(NOTE_WIDTHS, values.noteWidth, DEFAULT_APPEARANCE.noteWidth),
  }
}

/** Where `scheme.js` looks for the choice before the vault's configuration is there. */
const SCHEME_KEY = 'topos.scheme'

/** Make the page look so, at once. */
export function applyAppearance({ scheme, noteSize, noteWidth }: Appearance): void {
  try {
    if (scheme === 'auto') localStorage.removeItem(SCHEME_KEY)
    else localStorage.setItem(SCHEME_KEY, scheme)
  } catch {
    // storage unavailable: the scheme still changes when the system's does
  }
  window.dispatchEvent(new Event('topos:scheme'))
  // the desktop app's own parts (menus, a window before its page is there) follow too
  void window.toposDesktop?.setScheme(scheme)

  const { style } = document.documentElement
  const set = (name: string, value: string | undefined) =>
    value === undefined ? style.removeProperty(name) : style.setProperty(name, value)
  set('--topos-note-size', noteSize === DEFAULT_APPEARANCE.noteSize ? undefined : `${noteSize}px`)
  set('--topos-note-width', WIDTHS[noteWidth])
  // editors keep the heights they measured until told that things changed size
  window.dispatchEvent(new Event('resize'))
}

/** The scheme the page is drawn in now, and its changes, for what cannot use the colour tokens. */
export const pageScheme = {
  current: (): 'light' | 'dark' => (document.documentElement.dataset.scheme === 'dark' ? 'dark' : 'light'),
  subscribe(listener: (scheme: 'light' | 'dark') => void): () => void {
    const observer = new MutationObserver(() => listener(pageScheme.current()))
    observer.observe(document.documentElement, { attributeFilter: ['data-scheme'] })
    return () => observer.disconnect()
  },
}
