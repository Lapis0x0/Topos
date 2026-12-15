/**
 * Hotkeys are written like `Mod+Shift+P`: modifiers then a key, joined by
 * `+`. `Mod` is ⌘ on macOS and Ctrl elsewhere.
 */
const isMac = () => /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '')

/** Whether a keyboard event matches a hotkey like `Mod+Shift+P`. */
export function matchesHotkey(
  event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>,
  hotkey: string,
  mac = isMac(),
): boolean {
  const parts = hotkey.split('+')
  const key = parts.pop()!.toLowerCase()
  const want = { mod: false, shift: false, alt: false, ctrl: false, meta: false }
  for (const part of parts) {
    const name = part.toLowerCase()
    if (name in want) want[name as keyof typeof want] = true
  }
  const meta = want.meta || (want.mod && mac)
  const ctrl = want.ctrl || (want.mod && !mac)
  return (
    event.key.toLowerCase() === key &&
    event.metaKey === meta &&
    event.ctrlKey === ctrl &&
    event.shiftKey === want.shift &&
    event.altKey === want.alt
  )
}

/** The text a hotkey is shown as: `⌘P` on macOS, `Ctrl+P` elsewhere. */
export function hotkeyLabel(hotkey: string, mac = isMac()): string {
  const map: Record<string, string> = mac
    ? { mod: '⌘', shift: '⇧', alt: '⌥', ctrl: '⌃', meta: '⌘' }
    : { mod: 'Ctrl', shift: 'Shift', alt: 'Alt', ctrl: 'Ctrl', meta: 'Win' }
  const parts = hotkey.split('+')
  const key = parts.pop()!
  const mods = parts.map((p) => map[p.toLowerCase()] ?? p)
  return mac ? mods.join('') + key.toUpperCase() : [...mods, key.toUpperCase()].join('+')
}

/** A hotkey in one canonical spelling, for comparing two of them: `shift+mod+p` and `Mod+Shift+P` agree. */
export function normalizeHotkey(hotkey: string): string {
  const parts = hotkey.split('+')
  const key = parts.pop()!.toLowerCase()
  return [...parts.map((part) => part.toLowerCase()).sort(), key].join('+')
}
