import type { Context } from '@topos/cordis'
import { EditorView } from '@codemirror/view'
import { dirname, joinVaultPath, normalizeVaultPath, type FsChange } from '@topos/core/client'
import {
  configureEditorEnvironment,
  createEditorState,
  mountEditor,
  openMarkdownFile,
  saveMarkdownFile,
  type EditorOwnEnvironment,
  type MarkdownEditor,
  type MarkdownFile,
} from '@topos/markdown-editor'

/** What a Markdown tab remembers between sessions. */
export interface MarkdownViewState {
  anchor: number
  head: number
  scrollTop: number
}

export interface MarkdownDocumentOptions {
  ctx: Context
  path: string
  parent: HTMLElement
  state: MarkdownViewState | undefined
  onStateChange(state: MarkdownViewState): void
  /** Delay between the last keystroke and the save, in milliseconds. Default 300. */
  saveDelay?: number
}

let environmentConfigured = false

/** The page-wide editor environment: language, color scheme, clipboard and external links. */
function configureEnvironment(ctx: Context): void {
  if (environmentConfigured) return
  environmentConfigured = true
  const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)')
  configureEditorEnvironment({
    language: ctx.i18n.locale.getSnapshot(),
    colorScheme: media
      ? {
          current: () => (media.matches ? 'dark' : 'light'),
          subscribe: (cb) => {
            const on = () => cb(media.matches ? 'dark' : 'light')
            media.addEventListener('change', on)
            return () => media.removeEventListener('change', on)
          },
        }
      : 'light',
    copyText: (text) => void navigator.clipboard?.writeText(text),
    openExternal: (url) => void window.open(url, '_blank', 'noopener,noreferrer'),
  })
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * One Markdown file open in an editor: loads it, saves edits shortly after
 * they stop, follows changes made elsewhere and keeps the editor's syntax in
 * step with the registered Markdown syntaxes.
 *
 * Reading and writing go through `openMarkdownFile` / `saveMarkdownFile`, so
 * a file saved without edits is written back byte for byte.
 */
export class MarkdownDocument {
  private file?: MarkdownFile
  private editor?: MarkdownEditor
  private path: string
  private saveTimer?: ReturnType<typeof setTimeout>
  private saving?: Promise<void>
  private dirty = false
  private disposed = false
  private cleanups: (() => void)[] = []
  /** A line asked to be revealed before the editor existed. */
  private pendingReveal?: number

  constructor(private options: MarkdownDocumentOptions) {
    this.path = options.path
  }

  /** Load the file and mount the editor. Rejects with the read error when the file cannot be opened. */
  async open(): Promise<void> {
    const { ctx, parent, state } = this.options
    configureEnvironment(ctx)
    const file = openMarkdownFile(await ctx.fs.read(this.path))
    if (this.disposed) return
    this.file = file
    const editorState = createEditorState({
      doc: file.text,
      docPath: '/' + this.path,
      selection: state ? { anchor: state.anchor, head: state.head } : undefined,
      syntax: ctx.markdown.syntaxes.getSnapshot(),
      environment: {} satisfies EditorOwnEnvironment,
      host: {
        onChange: (_doc, isUserEdit) => {
          if (!isUserEdit) return
          this.dirty = true
          this.scheduleSave()
        },
        onMoved: () => this.reportState(),
        resolveImage: (src) => this.resolveImage(src),
        openLink: (absPath) => this.openLocal(absPath),
        getFolder: () => '/',
        listFiles: async () => ctx.vault.files(),
        saveAttachment: (_docPath, bytes, hint) => this.saveAttachment(bytes, hint),
      },
    })
    const editor = mountEditor(parent, editorState)
    this.editor = editor
    if (state) editor.view.scrollDOM.scrollTop = state.scrollTop
    if (this.pendingReveal !== undefined) this.reveal(this.pendingReveal)
    this.cleanups.push(ctx.markdown.syntaxes.subscribe(() => editor.setSyntax(ctx.markdown.syntaxes.getSnapshot())))
    this.cleanups.push(ctx.on('fs/changed', (changes) => void this.followChanges(changes)))
  }

  /** The editor, once open. */
  get view(): MarkdownEditor | undefined {
    return this.editor
  }

  /** The file was renamed: keep editing it under its new path. */
  setPath(path: string): void {
    if (path === this.path) return
    this.path = path
    this.editor?.setDocPath('/' + path)
  }

  /** The view became visible again: let CodeMirror measure itself. */
  shown(): void {
    this.editor?.view.requestMeasure()
  }

  /** Save now if there are unsaved edits. */
  async flush(): Promise<void> {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    if (this.saving) await this.saving
    if (this.dirty) await this.save()
  }

  /** Put the cursor at the start of a 0-based line and scroll it to the middle (once the file is open). */
  reveal(line: number): void {
    const view = this.editor?.view
    if (!view) {
      this.pendingReveal = line
      return
    }
    const target = view.state.doc.line(Math.min(Math.max(line + 1, 1), view.state.doc.lines))
    view.dispatch({ selection: { anchor: target.from }, effects: EditorView.scrollIntoView(target.from, { y: 'center' }) })
    view.focus()
  }

  /** Save pending edits, then tear the editor down. */
  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    for (const cleanup of this.cleanups.splice(0)) cleanup()
    try {
      await this.flush()
    } finally {
      this.editor?.destroy()
    }
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined
      void this.save()
    }, this.options.saveDelay ?? 300)
  }

  private async save(): Promise<void> {
    if (this.saving) {
      await this.saving
      if (!this.dirty) return
    }
    const editor = this.editor
    const file = this.file
    if (!editor || !file) return
    const doc = editor.getDoc()
    this.dirty = false
    this.saving = (async () => {
      const bytes = saveMarkdownFile(doc, file)
      try {
        await this.options.ctx.fs.write(this.path, bytes)
        this.file = openMarkdownFile(bytes)
      } catch (error) {
        this.dirty = true
        this.options.ctx.logger('markdown').warn('could not save %s: %s', this.path, error)
      }
    })()
    try {
      await this.saving
    } finally {
      this.saving = undefined
    }
    if (editor.getDoc() !== doc) this.dirty = true
  }

  /**
   * Another client or program changed the file. Without unsaved edits, show
   * the new content in place (the caret and scroll stay where they were);
   * with unsaved edits, keep them, and the next save wins.
   */
  private async followChanges(changes: FsChange[]): Promise<void> {
    const touched = changes.some((c) => c.path === this.path && (c.kind === 'modify' || c.kind === 'create'))
    if (!touched || this.dirty || this.saving || !this.editor || !this.file) return
    let bytes: Uint8Array
    try {
      bytes = await this.options.ctx.fs.read(this.path)
    } catch {
      return
    }
    if (this.disposed || this.dirty || this.saving || sameBytes(bytes, this.file.bytes)) return
    const file = openMarkdownFile(bytes)
    this.file = file
    this.editor.setDoc(file.text)
  }

  private reportState(): void {
    const view = this.editor?.view
    if (!view) return
    const { anchor, head } = view.state.selection.main
    this.options.onStateChange({ anchor, head, scrollTop: view.scrollDOM.scrollTop })
  }

  private resolveImage(src: string): string | null {
    if (/^https?:\/\//i.test(src)) return src
    if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return null
    try {
      const decoded = decodeURI(src.split(/[?#]/)[0]!)
      const path = decoded.startsWith('/') ? normalizeVaultPath(decoded.slice(1)) : joinVaultPath(dirname(this.path), decoded)
      return this.options.ctx.remote.fileUrl(path)
    } catch {
      return null
    }
  }

  private openLocal(absPath: string): void {
    try {
      this.options.ctx.workspace.open(normalizeVaultPath(absPath.replace(/^\/+/, '')))
    } catch (error) {
      this.options.ctx.logger('markdown').warn(error)
    }
  }

  private async saveAttachment(bytes: Uint8Array, hint: string | null): Promise<string | null> {
    const ctx = this.options.ctx
    const ext = hint?.includes('/') ? (hint.split('/')[1] ?? 'png').replace('jpeg', 'jpg') : (hint?.split('.').pop() ?? 'png')
    const base =
      hint && !hint.includes('/')
        ? hint.replace(/\.[^.]*$/, '')
        : `Pasted image ${new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)}`
    const dir = dirname(this.path)
    for (let n = 0; n < 1000; n++) {
      const name = `${base}${n === 0 ? '' : ` ${n}`}.${ext}`
      const path = joinVaultPath(dir, name)
      if (await ctx.fs.stat(path)) continue
      try {
        await ctx.fs.write(path, bytes)
        return encodeURI(name)
      } catch (error) {
        ctx.logger('markdown').warn(error)
        return null
      }
    }
    return null
  }
}
