import { Service, type Context } from '@topos/cordis'
import { inspectRegistrations } from '../shared/index.ts'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    commands: Commands
  }
}

export interface Command {
  /** Stable identity, e.g. `file.rename`. */
  id: string
  /** The name shown in the palette, resolved when shown. */
  title: () => string
  run(): void | Promise<void>
  /** A key combination such as `Mod+P` (`Mod` is ⌘ on macOS and Ctrl elsewhere). */
  hotkey?: string
  /** Whether the command can run right now; hidden from the palette and ignored by its hotkey when false. */
  available?: () => boolean
}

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

/**
 * Commands (`ctx.commands`): everything the user can do by name or by key.
 * The palette lists them; their hotkeys are handled for the whole window,
 * before the focused element sees the key.
 */
export class Commands extends Service {
  readonly list = new Observable<readonly Command[]>([])

  constructor(ctx: Context) {
    super(ctx, 'commands')
  }

  [inspectRegistrations]() {
    return this.list.getSnapshot().map((c) => c.id)
  }

  /** Add a command. Returns a disposer; unloading the caller also removes it. */
  register(command: Command): () => void {
    return this.ctx.effect(() => {
      this.list.set([...this.list.getSnapshot(), command])
      return () => this.list.set(this.list.getSnapshot().filter((c) => c !== command))
    }, `commands.register(${command.id})`) as () => void
  }

  /** The commands that can run now. */
  available(): Command[] {
    return this.list.getSnapshot().filter((c) => c.available?.() ?? true)
  }

  /** Run a command by id. Returns false when there is no such command or it cannot run now. */
  execute(id: string): boolean {
    const command = this.available().find((c) => c.id === id)
    if (!command) return false
    void Promise.resolve()
      .then(() => command.run())
      .catch((error: unknown) => this.ctx.logger('commands').error(error))
    return true
  }

  /** Handle a key press for the window: run the matching command, if any. Returns whether it did. */
  handleKey(event: KeyboardEvent): boolean {
    for (const command of [...this.available()].reverse()) {
      if (command.hotkey && matchesHotkey(event, command.hotkey)) {
        event.preventDefault()
        event.stopPropagation()
        this.execute(command.id)
        return true
      }
    }
    return false
  }
}
