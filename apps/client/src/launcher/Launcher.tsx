import { useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent, type SyntheticEvent } from 'react'
import type { DesktopBridge, DesktopVault, DesktopVaults } from '@topos/core/shared'
import { Button, Icon, IconButton, Menu, useFlip, type MenuEntry } from '@topos/ui'
import type { Text } from './text.ts'

/**
 * The vault manager (design canvas, board 「库管理器」): the three vaults
 * opened last as cards on a desk, every vault by name below with a filter,
 * and a yellow card to make a new one. With no vault yet, a welcome.
 */
export function Launcher({ desktop, text }: { desktop: DesktopBridge; text: Text }) {
  const [data, setData] = useState<DesktopVaults | null>(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    const load = () => void desktop.vaults().then(setData)
    load()
    return desktop.onChange(load)
  }, [desktop])

  // a folder dropped anywhere on the window opens as a vault
  const drop = {
    onDragOver: (event: DragEvent) => {
      if (event.dataTransfer.types.includes('Files')) event.preventDefault()
    },
    onDrop: (event: DragEvent) => {
      const file = event.dataTransfer.files[0]
      if (!file) return
      event.preventDefault()
      void desktop.open(desktop.pathForFile(file))
    },
  }

  if (!data) return null
  const props = { desktop, text, data }
  return (
    <main className="topos-launcher" {...drop}>
      {!creating && data.vaults.length === 0 ? (
        <Welcome {...props} onCreate={() => setCreating(true)} />
      ) : (
        <Vaults {...props} creating={creating} onCreate={setCreating} />
      )}
    </main>
  )
}

interface Props {
  desktop: DesktopBridge
  text: Text
  data: DesktopVaults
}

/** A path as people read it: `~` for the home folder. */
function shortPath(path: string, home: string): string {
  return home && (path === home || path.startsWith(home + '/') || path.startsWith(home + '\\')) ? '~' + path.slice(home.length) : path
}

/** The desk of cards, or the new-vault form in its place; every vault below either way. */
function Vaults({ desktop, text, data, creating, onCreate }: Props & { creating: boolean; onCreate(creating: boolean): void }) {
  const [query, setQuery] = useState('')
  const [menu, setMenu] = useState<{ vault: DesktopVault; at: { x: number; y: number } } | null>(null)
  const now = new Date()
  const cards = data.vaults.filter((vault) => !vault.missing).slice(0, 3)
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    return [...data.vaults]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((vault) => !needle || vault.name.toLocaleLowerCase().includes(needle) || vault.path.toLocaleLowerCase().includes(needle))
  }, [data.vaults, query])
  const list = useRef<HTMLDivElement>(null)
  // filtering fades rows in and out and slides the rest
  useFlip(list, { watch: shown })

  const choose = (vault: DesktopVault) => void (vault.missing ? desktop.relocate(vault.path) : desktop.open(vault.path))
  const openMenu = (vault: DesktopVault, event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    setMenu({ vault, at: { x: event.clientX, y: event.clientY } })
  }

  const desk = creating ? (
    <CreateForm desktop={desktop} text={text} data={data} onCancel={() => onCreate(false)} />
  ) : (
    <>
      <section className="topos-launcher-desk" aria-label={text.recent}>
        <h2 className="topos-launcher-label">{text.recent}</h2>
        <div className="topos-launcher-cards">
          <button type="button" className="topos-launcher-card" data-new onClick={() => onCreate(true)}>
            <span className="topos-launcher-plus">
              <Icon icon="plus" size={15} />
            </span>
            <span className="topos-launcher-card-name">{text.newVault}</span>
          </button>
          {cards.map((vault) => (
            <button
              key={vault.path}
              type="button"
              className="topos-launcher-card"
              title={vault.path}
              onClick={() => choose(vault)}
              onContextMenu={(event) => openMenu(vault, event)}
            >
              <span className="topos-launcher-card-name">{vault.name}</span>
              <span className="topos-launcher-card-path">{shortPath(vault.path, data.home)}</span>
              <span className="topos-launcher-card-space" />
              {vault.recent && <span className="topos-launcher-card-note">{vault.recent}</span>}
              <span className="topos-launcher-card-meta">
                {[text.when(vault.opened, now), vault.notes !== undefined && text.notes(vault.notes)].filter(Boolean).join(' · ')}
              </span>
            </button>
          ))}
        </div>
      </section>
    </>
  )

  return (
    <>
      {desk}
      <div className="topos-launcher-list-head">
        <h2 className="topos-launcher-label">
          {text.all} <span className="topos-launcher-count">{data.vaults.length}</span>
        </h2>
        <label className="topos-launcher-filter">
          <Icon icon="search" size={14} />
          <input
            type="search"
            placeholder={text.filter}
            aria-label={text.filter}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>
      <div ref={list} className="topos-launcher-list" role="list">
        {shown.map((vault) => (
          <div
            key={vault.path}
            role="listitem"
            data-flip={vault.path}
            className="topos-launcher-row"
            data-missing={vault.missing || undefined}
          >
            <button
              type="button"
              className="topos-launcher-row-main"
              title={vault.path}
              onClick={() => choose(vault)}
              onContextMenu={(event) => openMenu(vault, event)}
            >
              <span className="topos-launcher-row-name">{vault.name}</span>
              {vault.missing ? (
                <span className="topos-launcher-row-missing">
                  <Icon icon="warning" size={13} />
                  {text.missing}
                </span>
              ) : (
                <span className="topos-launcher-row-path">{shortPath(vault.path, data.home)}</span>
              )}
              <span className="topos-launcher-row-when">{text.when(vault.opened, now)}</span>
            </button>
            <IconButton icon="more" size="sm" label={text.more} onClick={(event) => openMenu(vault, event)} />
          </div>
        ))}
        {shown.length === 0 && <p className="topos-launcher-empty">{text.noMatch}</p>}
      </div>

      {!creating && <Footer desktop={desktop} text={text} />}
      {menu && (
        <Menu label={menu.vault.name} entries={entriesFor(menu.vault, data, desktop, text)} at={menu.at} onClose={() => setMenu(null)} />
      )}
    </>
  )
}

function entriesFor(vault: DesktopVault, data: DesktopVaults, desktop: DesktopBridge, text: Text): MenuEntry[] {
  if (vault.missing) {
    return [
      { id: 'relocate', label: text.relocate, icon: 'move', run: () => void desktop.relocate(vault.path) },
      { kind: 'separator' },
      { id: 'forget', label: text.forget, icon: 'close', run: () => void desktop.forget(vault.path) },
    ]
  }
  return [
    { id: 'reveal', label: text.reveal(desktop.platform), icon: 'folder', run: () => void desktop.reveal(vault.path) },
    { id: 'copy', label: text.copyPath, icon: 'link', run: () => void desktop.copyPath(vault.path) },
    { kind: 'separator' },
    {
      id: 'delete',
      label: text.delete,
      icon: 'trash',
      danger: true,
      confirm: text.confirmDelete,
      // the vault open in a window now stays
      disabled: vault.path === data.current,
      run: () => void desktop.trash(vault.path),
    },
  ]
}

function Footer({ desktop, text }: { desktop: DesktopBridge; text: Text }) {
  const open = async () => {
    const path = await desktop.chooseFolder()
    if (path) await desktop.open(path)
  }
  return (
    <footer className="topos-launcher-footer">
      <Button icon="folder" onClick={() => void open()}>
        {text.openFolder}
      </Button>
      <span className="topos-launcher-hint">{text.dropHint}</span>
      <span className="topos-launcher-space" />
      <Logo size={18} />
      <span className="topos-launcher-version">
        <strong>Topos</strong> {desktop.version}
      </span>
    </footer>
  )
}

/**
 * The new-vault form on the desk, with its own footer: the name is the
 * folder's, the place defaults to Documents, and the footer says where the
 * folder will be. The form spans desk and footer; the list stays between.
 */
function CreateForm({ desktop, text, data, onCancel }: Props & { onCancel(): void }) {
  const [name, setName] = useState('')
  const [parent, setParent] = useState(data.defaultParent)
  const target = `${parent.replace(/[\\/]+$/, '')}${desktop.platform === 'win32' ? '\\' : '/'}${name.trim()}`
  const ready = name.trim() !== '' && !/[\\/]/.test(name)
  const submit = (event: SyntheticEvent) => {
    event.preventDefault()
    if (ready) void desktop.create(name.trim(), parent)
  }
  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && onCancel()
    addEventListener('keydown', escape)
    return () => removeEventListener('keydown', escape)
  }, [onCancel])
  return (
    <form id="topos-launcher-create" className="topos-launcher-create" onSubmit={submit}>
      <section className="topos-launcher-desk" data-form>
        <div className="topos-launcher-form">
          <h2 className="topos-launcher-form-title">
            <NewCardGlyph />
            {text.newVault}
          </h2>
          <div className="topos-launcher-fields">
            <label className="topos-launcher-field">
              <span>{text.name}</span>
              <input className="topos-input" autoFocus value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <div className="topos-launcher-field">
              <span>{text.place}</span>
              <div className="topos-launcher-place">
                <span className="topos-launcher-place-path" title={parent}>
                  <Icon icon="folder" size={15} />
                  {shortPath(parent, data.home)}
                </span>
                <Button
                  onClick={() =>
                    void desktop.chooseFolder().then((path) => {
                      if (path) setParent(path)
                    })
                  }
                >
                  {text.change}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* the form is display: contents, so this footer takes its place at the bottom, after the list (launcher.css) */}
      <footer className="topos-launcher-footer" data-create>
        <span className="topos-launcher-hint" data-grow>
          {ready ? text.willCreate(shortPath(target, data.home)) : ''}
        </span>
        <Button variant="ghost" onClick={onCancel}>
          {text.cancel}
        </Button>
        <Button variant="primary" type="submit" disabled={!ready}>
          {text.create}
        </Button>
      </footer>
    </form>
  )
}

function Welcome({ desktop, text, onCreate }: Props & { onCreate(): void }) {
  const open = async () => {
    const path = await desktop.chooseFolder()
    if (path) await desktop.open(path)
  }
  return (
    <div className="topos-launcher-welcome">
      <div className="topos-launcher-desk" data-welcome>
        <DeskCards />
      </div>
      <div className="topos-launcher-welcome-body">
        <h1>{text.welcome}</h1>
        <p>{text.welcomeBody}</p>
        <div className="topos-launcher-welcome-actions">
          <Button variant="primary" icon="plus" onClick={onCreate}>
            {text.newVault}
          </Button>
          <Button icon="folder" onClick={() => void open()}>
            {text.openFolder}
          </Button>
        </div>
        <span className="topos-launcher-space" />
        <p className="topos-launcher-hint">{text.obsidian}</p>
      </div>
    </div>
  )
}

// The icon's three cards: the bar, the stem, and the small new card.
const BAR = 'M14.12 21.05 L44.12 13.25 L42.17 19.75 L12.18 27.55 Z'
const STEM = 'M21.62 31.75 L31.62 29.15 L25.93 48.15 L15.93 50.75 Z'
const NEW = 'M44.33 23.25 L51.83 21.30 L49.58 28.80 L42.08 30.75 Z'

function Logo({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Topos">
      <rect width="64" height="64" rx="15" fill="#5b3cc4" />
      <g strokeLinejoin="round" strokeWidth="1.8">
        <path d={BAR} fill="#ffffff" stroke="#ffffff" />
        <path d={STEM} fill="#ffffff" stroke="#ffffff" />
        <path d={NEW} fill="#ffd75e" stroke="#ffd75e" />
      </g>
    </svg>
  )
}

function NewCardGlyph() {
  return (
    <svg width="20" height="20" viewBox="40.5 19.5 13 13" aria-hidden="true">
      <path d={NEW} fill="#ebc443" stroke="#ebc443" strokeWidth="2.2" strokeLinejoin="round" />
      <path d={NEW} fill="#ffd75e" stroke="#ffd75e" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  )
}

/** The welcome picture: the icon's three cards laid out on the desk. */
function DeskCards() {
  return (
    <svg className="topos-launcher-desk-cards" width="200" height="186" viewBox="4 6 56 52" aria-hidden="true">
      <g className="topos-launcher-desk-shadow" strokeWidth="1.8" strokeLinejoin="round" transform="translate(1.3 2)">
        <path d={BAR} />
        <path d={STEM} />
        <path d={NEW} />
      </g>
      <g strokeLinejoin="round">
        <path className="topos-launcher-desk-edge" d={BAR} strokeWidth="2.3" />
        <path className="topos-launcher-desk-paper" d={BAR} strokeWidth="1.8" />
        <path className="topos-launcher-desk-edge" d={STEM} strokeWidth="2.3" />
        <path className="topos-launcher-desk-paper" d={STEM} strokeWidth="1.8" />
        <path d={NEW} fill="#ebc443" stroke="#ebc443" strokeWidth="2.3" />
        <path d={NEW} fill="#ffd75e" stroke="#ffd75e" strokeWidth="1.8" />
      </g>
      <g className="topos-launcher-desk-lines" fill="none" strokeWidth=".8" strokeLinecap="round">
        <path d="M15.94 22.38 L31.54 18.32" />
        <path d="M15.36 24.33 L25.56 21.67" />
        <path d="M21.9 34.2 L26.6 33" />
        <path d="M21.2 36.6 L28.1 34.8" />
        <path d="M20.5 39 L25.4 37.7" />
      </g>
    </svg>
  )
}
