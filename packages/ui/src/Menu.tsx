import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconSource } from './Icon.tsx'
import { useExitAnimation } from './motion.ts'

export type MenuEntry =
  | {
      kind?: 'item'
      id: string
      label: string
      icon?: IconSource
      /** A key combination, already formatted (`⌘↵`). */
      hint?: string
      /** For a choice that is on or off: a check at the end while it is on. */
      checked?: boolean
      /** Red, for destructive actions. Menus put them last. */
      danger?: boolean
      /**
       * Ask once more, in place: the first choice turns the item red and shows
       * this label instead; only a second choice runs it. Moving to another
       * item or Escape takes it back.
       */
      confirm?: string
      disabled?: boolean
      run(): void
    }
  | { kind: 'separator' }
  | { kind: 'heading'; label: string }

type MenuItem = Extract<MenuEntry, { id: string }>

const isItem = (entry: MenuEntry): entry is MenuItem => entry.kind === undefined || entry.kind === 'item'

export interface MenuProps {
  /** The accessible name, usually what the menu acts on. */
  label: string
  entries: readonly MenuEntry[]
  /** Viewport point to open at; the menu shifts to stay on screen. */
  at: { x: number; y: number }
  onClose(): void
}

/**
 * A context or overflow menu. Keyboard: arrows move, Home and End jump, a
 * letter jumps to the next item starting with it, Enter or Space runs, Escape
 * and Tab close. Choosing an item closes the menu before running it; an item
 * with `confirm` asks once more in place first.
 */
export function Menu({ label, entries, at, onClose }: MenuProps) {
  const surface = useRef<HTMLDivElement>(null)
  useExitAnimation(surface, { size: 'pop' })
  const [position, setPosition] = useState(at)
  // the item waiting for its second choice
  const [armed, setArmed] = useState<string | null>(null)
  const items = entries.filter(isItem)
  const enabled = items.filter((item) => !item.disabled)

  useLayoutEffect(() => {
    const box = surface.current?.getBoundingClientRect()
    if (!box) return
    const margin = 8
    setPosition({
      x: Math.max(margin, Math.min(at.x, window.innerWidth - box.width - margin)),
      y: Math.max(margin, Math.min(at.y, window.innerHeight - box.height - margin)),
    })
  }, [at.x, at.y])

  // The latest onClose, so callers may pass a new function on every render.
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    // Focus the first enabled item once, when the menu opens.
    surface.current?.querySelector<HTMLElement>('.topos-menu-item:not([aria-disabled])')?.focus()
    const outside = (event: PointerEvent) => {
      if (!surface.current?.contains(event.target as Node)) close.current()
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [])

  const choose = (item: MenuItem) => {
    if (item.disabled) return
    if (item.confirm !== undefined && armed !== item.id) return setArmed(item.id)
    onClose()
    item.run()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = enabled.findIndex((item) => item.id === (document.activeElement as HTMLElement | null)?.dataset.id)
    const go = (index: number) => {
      event.preventDefault()
      setArmed(null)
      focusItem(surface.current, enabled[(index + enabled.length) % enabled.length]?.id)
    }
    switch (event.key) {
      case 'ArrowDown':
        return go(current + 1)
      case 'ArrowUp':
        return go(current < 0 ? -1 : current - 1)
      case 'Home':
        return go(0)
      case 'End':
        return go(-1)
      case 'Escape':
        event.preventDefault()
        // the first Escape takes back a pending confirmation
        return armed !== null ? setArmed(null) : onClose()
      case 'Tab':
        event.preventDefault()
        return onClose()
      case 'Enter':
      case ' ':
        event.preventDefault()
        if (current >= 0) choose(enabled[current])
        return
      default: {
        if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return
        const letter = event.key.toLocaleLowerCase()
        for (let step = 1; step <= enabled.length; step++) {
          const index = (current + step) % enabled.length
          if (enabled[index].label.toLocaleLowerCase().startsWith(letter)) return go(index)
        }
      }
    }
  }

  return createPortal(
    <div
      ref={surface}
      role="menu"
      aria-label={label}
      className="topos-menu"
      style={{ left: position.x, top: position.y }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {entries.map((entry, index) =>
        entry.kind === 'separator' ? (
          <div key={`separator-${index}`} role="separator" className="topos-menu-separator" />
        ) : entry.kind === 'heading' ? (
          <div key={`heading-${index}`} role="presentation" className="topos-menu-heading">
            {entry.label}
          </div>
        ) : (
          <button
            key={entry.id}
            type="button"
            role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={entry.checked}
            className="topos-menu-item"
            data-id={entry.id}
            data-danger={entry.danger || undefined}
            data-confirming={armed === entry.id || undefined}
            aria-disabled={entry.disabled || undefined}
            tabIndex={-1}
            onClick={() => choose(entry)}
            onPointerMove={(event) => {
              if (armed !== null && armed !== entry.id) setArmed(null)
              if (!entry.disabled) event.currentTarget.focus()
            }}
          >
            {entry.icon ? <Icon icon={entry.icon} size={15} /> : <span className="topos-menu-icon-space" />}
            <span className="topos-menu-label">{armed === entry.id ? entry.confirm : entry.label}</span>
            {entry.hint && <span className="topos-menu-hint">{entry.hint}</span>}
            {entry.checked && <Icon icon="check" size={15} />}
          </button>
        ),
      )}
    </div>,
    document.body,
  )
}

function focusItem(surface: HTMLElement | null, id: string | undefined) {
  if (!surface || id === undefined) return
  surface.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus()
}
