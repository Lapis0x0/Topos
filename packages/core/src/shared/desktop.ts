/**
 * What the desktop app's preload script gives its windows as
 * `window.toposDesktop`. The web version has none of it. The vault manager
 * window gets all of it; a vault's window and its settings' may only open the
 * manager and each other, set the scheme and change to a new build (the
 * desktop main process refuses the rest from anywhere else).
 */

/** A vault the desktop app knows, as the vault manager shows it. */
export interface DesktopVault {
  path: string
  /** Its folder's name. */
  name: string
  /** When it was last opened, ISO 8601. */
  opened: string
  /** Markdown notes in it, counted when it was last opened or closed. */
  notes?: number
  /** Title of the note edited last. */
  recent?: string
  /** Its folder is no longer there. */
  missing: boolean
}

export interface DesktopVaults {
  vaults: DesktopVault[]
  /** The vault open in a window now, if any: it cannot be deleted. */
  current?: string
  /** Where new vaults go unless another place is chosen (the Documents folder). */
  defaultParent: string
  /** The person's home folder, shown as `~` in paths. */
  home: string
}

export interface DesktopUpdateState {
  /** A newer build waits to take this one's place. */
  waiting: boolean
  /** The app must start again for all of it. */
  restartNeeded: boolean
  /** The build in use; absent when the app runs from source. */
  build?: string
}

/** The settings' own window, and what its page may ask for. */
export interface DesktopSettingsBridge {
  /** Show it at a section, or as it is for `''`. */
  open(section: string): Promise<void>
  /** From the settings' page: it is drawn, and its window may be seen. */
  ready(): Promise<void>
  close(): Promise<void>
  /** From the settings' page: open an address in the vault's window. */
  openInVault(address: string): Promise<void>
  /** To the settings' page: go to a section. */
  onShow(listener: (section: string) => void): () => void
  /**
   * To the settings' page: it is about to go. Resolves once everything is
   * saved; `false` keeps it for now when a newer build would take its place.
   */
  onLeave(listener: (reason: 'close' | 'update') => Promise<boolean>): () => void
  /** To the vault's page: open an address. */
  onOpen(listener: (address: string) => void): () => void
  /** Where the open vault is. */
  vault(): Promise<string>
  revealVault(): Promise<void>
  /** Change to the newer build at once. */
  updateNow(): Promise<void>
}

export interface DesktopBridge {
  /** Absent for a page newer than the app around it, which was started before the settings had a window. */
  settings?: DesktopSettingsBridge
  platform: 'darwin' | 'win32' | 'linux'
  version: string
  /** Show the vault manager (from a vault's window). */
  openManager(): Promise<void>
  /** Draw the app's own parts light or dark, now and at the next start (from a vault's window). */
  setScheme(scheme: 'auto' | 'light' | 'dark'): Promise<void>
  updateState(): Promise<DesktopUpdateState>
  /** Get the newer build ready beside this one. False when there is none, or it does not start. */
  prepareUpdate(): Promise<boolean>
  /**
   * Replace this page, and the settings', with the prepared build's; `focus` puts the caret back in the note.
   * Everything must be saved. False when the settings cannot go now.
   */
  applyUpdate(focus: boolean): Promise<boolean | void>
  /** Quit the app and start it again. */
  restart(): Promise<void>
  /** Called when a newer build is there; `now` when the person asked for it. */
  onUpdate(listener: (now: boolean) => void): () => void
  vaults(): Promise<DesktopVaults>
  /** Open a folder as the vault, in place of the one open now. */
  open(path: string): Promise<void>
  /** Make the folder `name` in `parent` and open it. */
  create(name: string, parent: string): Promise<void>
  /** Ask for a folder; null when cancelled. */
  chooseFolder(): Promise<string | null>
  reveal(path: string): Promise<void>
  copyPath(path: string): Promise<void>
  /** Move the vault's folder to the system trash and forget it. */
  trash(path: string): Promise<void>
  /** Take the vault off the list; its folder is not touched. */
  forget(path: string): Promise<void>
  /** Ask where a missing vault's folder went, and follow it there. */
  relocate(path: string): Promise<void>
  /** The path of a file or folder dropped on the window. */
  pathForFile(file: File): string
  /** Called when the list changed in the main process (a summary arrived, say). */
  onChange(listener: () => void): () => void
}

declare global {
  interface Window {
    toposDesktop?: DesktopBridge
  }
}
