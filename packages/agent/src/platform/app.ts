import type { AssistantSettings } from '../core/assistants/types.ts'
import { topModal, type Anchor } from '@topos/ui'
import type { Modals } from './modals.ts'
import type { CurrentFileViewState } from '../types/mentionable.ts'
import { basename, dirname, extname, stem, type LocationTarget } from './paths.ts'

/**
 * What the chat asks of the application around it, in the few shapes its
 * components were written against. `client/platform` implements it on the
 * services of Topos; nothing else in the chat knows where it runs.
 */

/** A file of the vault. Plain data: it travels to the host inside a message. */
export interface TFile {
  path: string
  name: string
  basename: string
  extension: string
  /** When the file was last changed; known only of a file of the vault's list. */
  mtime?: number
}

/** A folder of the vault; the vault itself is `''`. */
export interface TFolder {
  path: string
  name: string
}

export const fileAt = (path: string): TFile => ({
  path,
  name: basename(path),
  basename: stem(path),
  extension: extname(path),
})

export const folderAt = (path: string): TFolder => ({ path, name: basename(path) })

export const isFile = (entry: TFile | TFolder): entry is TFile => 'extension' in entry

export const parentPath = dirname

export interface AppVault {
  getName(): string
  getFileByPath(path: string): TFile | null
  getFolderByPath(path: string): TFolder | null
  getFiles(): TFile[]
  getFolders(): TFolder[]
  /** Where in the vault an absolute path is; `null` outside it, or when the vault's place is not known here. */
  pathOf(absolutePath: string): string | null
  read(file: TFile): Promise<string>
  readBinary(file: TFile): Promise<Uint8Array>
  create(path: string, content: string): Promise<TFile>
  /** Calls back after files were created, changed, moved or removed. Returns a function that stops. */
  onChange(listener: (paths: readonly string[]) => void): () => void
}

/** Lines count from 1. */
export interface NoteSelection {
  file: TFile
  content: string
  startLine: number
  endLine: number
}

export interface AppWorkspace {
  /** The note, board or other file in front on the stage. */
  getActiveFile(): TFile | null
  /** What of it the person sees, when it is a note open in an editor. */
  getActiveViewState(): CurrentFileViewState | undefined
  /** Extensions of the files some page shows, besides notes. */
  openableExtensions(): readonly string[]
  onActiveFileChange(listener: () => void): () => void
  /** Calls back with what the person selects in the note in front, `null` when they take the selection away there. */
  onNoteSelection(listener: (selection: NoteSelection | null) => void): () => void
  /** Files open in tabs, the current one first. */
  getOpenFiles(): TFile[]
  openFile(path: string, options?: { newTab?: boolean; at?: LocationTarget }): void
  /** Follow a link written in a message: a wikilink's target, or a path of the vault. */
  openLinkText(link: string, sourcePath: string, newTab: boolean): Promise<void>
}

export interface MenuItem {
  title: string
  icon?: string
  danger?: boolean
  checked?: boolean
  disabled?: boolean
  onClick(): void
}

/** What agents changed and the person has not kept or taken back yet. */
export interface AppPendingEdits {
  subscribe(listener: () => void): () => void
  /** By path. */
  getSnapshot(): ReadonlyMap<string, string>
  /** Open the file at the first change. */
  show(path: string): Promise<void>
  /** Put the file back to what it was before them. */
  takeBack(path: string): Promise<void>
}

export interface App {
  pendingEdits: AppPendingEdits
  vault: AppVault
  workspace: AppWorkspace
  keymap: Keymap
  /** `file`: the notice offers to open it. */
  notice(message: string, file?: string): void
  showMenu(items: readonly MenuItem[], at: Anchor): void
  /** Dialogs over the chat. */
  modals: Modals
  confirm(options: { title: string; message: string; ctaText?: string }): Promise<boolean>
  /**
   * Show Markdown in `element` as notes show it. `onDraw` runs each time it
   * was drawn: again once the code that draws formulas or diagrams has
   * loaded. Returns a function that takes its handlers away.
   */
  renderMarkdown(element: HTMLElement, markdown: string, sourcePath: string, onDraw: () => void): () => void
  /** Draw a formula into `element`. */
  renderMath(element: HTMLElement, source: string, display: boolean): void
  /** Put Markdown where the cursor is in the note in front, over its selection. `false`: no note is open for editing. */
  insertMarkdown(markdown: string): boolean
  /** Small values kept on this device. */
  loadLocal(key: string): string | null
  saveLocal(key: string, value: string | null): void
  /** The addresses being dragged from the file tree or a tab. */
  draggedPaths(data: DataTransfer | null): readonly string[]
  isDragged(data: DataTransfer | null): boolean
  /** Where a file dropped from outside is on this machine; only the desktop app is told. */
  pathOfDropped(file: File): string | null
  /** The settings of AI, at the agents or the models. */
  openSettings(tab?: 'agent' | 'models'): void
  /** The assistants of Topos's own agent, as they are set up now. */
  assistants: { subscribe(listener: () => void): () => void; getSnapshot(): AssistantSettings }
}

/** `true` keeps the event from the page; anything else lets it through. */
type KeyHandler = (event: KeyboardEvent) => false | void

/** Keys that mean something while a menu or an edit is open. */
export class Scope {
  private readonly bindings: { modifiers: readonly string[]; key: string; handler: KeyHandler }[] = []

  register(modifiers: readonly ('Mod' | 'Shift' | 'Alt')[], key: string, handler: KeyHandler): void {
    this.bindings.push({ modifiers, key: key.toLowerCase(), handler })
  }

  handle(event: KeyboardEvent): boolean {
    const wanted = (name: string, held: boolean, modifiers: readonly string[]) => modifiers.includes(name) === held
    for (const { modifiers, key, handler } of this.bindings) {
      if (event.key.toLowerCase() !== key) continue
      const mod = Platform.isMacOS ? event.metaKey : event.ctrlKey
      if (!wanted('Mod', mod, modifiers) || !wanted('Shift', event.shiftKey, modifiers) || !wanted('Alt', event.altKey, modifiers)) continue
      return handler(event) === false
    }
    return false
  }
}

/** The scopes in force, the last one pushed first. One behind a dialog opened since hears nothing. */
export class Keymap {
  private readonly scopes: { scope: Scope; modal: HTMLDialogElement | null }[] = []

  pushScope(scope: Scope): void {
    this.scopes.push({ scope, modal: topModal() })
  }

  popScope(scope: Scope): void {
    const index = this.scopes.findLastIndex((pushed) => pushed.scope === scope)
    if (index >= 0) this.scopes.splice(index, 1)
  }

  handle(event: KeyboardEvent): void {
    if (event.isComposing) return
    const scope = this.scopes.findLast(({ modal }) => modal === topModal())?.scope
    if (!scope?.handle(event)) return
    event.preventDefault()
    event.stopPropagation()
  }

  /** Whether the click or key asks for a new tab. */
  static isModEvent(event: { metaKey: boolean; ctrlKey: boolean; button?: number }): boolean {
    return (Platform.isMacOS ? event.metaKey : event.ctrlKey) || event.button === 1
  }
}

const platform = globalThis.navigator?.platform ?? ''

/** Where the page runs. A phone has no pointer that hovers. */
export const Platform = {
  isMacOS: /Mac|iPhone|iPad/.test(platform),
  isWin: /Win/.test(platform),
  isMobile: globalThis.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false,
}

let connected: App | null = null

/** The application, for code outside React. Set while the plugin is loaded. */
export function connectApp(app: App): () => void {
  connected = app
  const onKey = (event: KeyboardEvent) => app.keymap.handle(event)
  window.addEventListener('keydown', onKey, true)
  return () => {
    window.removeEventListener('keydown', onKey, true)
    if (connected === app) connected = null
  }
}

/** Say something in the corner of the window. */
export function notice(message: string, file?: string): void {
  connected?.notice(message, file)
}
