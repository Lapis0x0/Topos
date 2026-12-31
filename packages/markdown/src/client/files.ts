import { Service, type Context } from '@topos/cordis'
import { openMarkdownFile, saveMarkdownFile, type MarkdownEditor, type MarkdownFile } from '@topos/markdown-editor'
import { mergeText } from './merge-text.ts'
import type { FsChange } from '@topos/core/client'

declare module '@topos/cordis' {
  interface Context {
    markdownFiles: MarkdownFiles
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false
  return true
}

/** `path` is `from` or inside the folder `from`. */
const within = (path: string, from: string) => path === from || path.startsWith(`${from}/`)

/**
 * One Markdown file, shared by every editor that shows it: the bytes it was
 * read from, its current text, saving, and following changes made elsewhere.
 *
 * Each editor keeps its own state (selection, scroll, undo history); the
 * model keeps their texts the same. An edit in one editor is copied into the
 * others outside their undo history, the way a split view in one editor
 * would, and the file is written once for all of them. Saving goes through
 * `saveMarkdownFile` against the bytes last read or written, so a file
 * saved without edits is written back byte for byte.
 */
export class MarkdownFileModel {
  private file?: MarkdownFile
  /** The text as last edited or read; what a save writes. */
  private current = ''
  private loading?: Promise<string>
  private editors = new Set<MarkdownEditor>()
  private saveTimer?: ReturnType<typeof setTimeout>
  private saving?: Promise<void>
  private dirty = false
  /** The text another program last wrote over, as the file had it and as the editors had it, when those were not the same. */
  private ahead?: { file: string; editors: string }
  /** How many views hold the model; it is dropped when the last one lets go. */
  users = 0

  constructor(
    private ctx: Context,
    public path: string,
    private saveDelay: number,
  ) {}

  /** The current text: read once, then kept by the model. Rejects with the read error when the file cannot be opened. */
  load(): Promise<string> {
    this.loading ??= (async () => {
      this.file = openMarkdownFile(await this.ctx.fs.read(this.path))
      // an editor may have been typed in before the file was read: what was typed stays
      if (!this.dirty) this.current = this.file.text
      return this.current
    })()
    // a failed read is tried again by the next view that opens the file
    this.loading.catch(() => (this.loading = undefined))
    return this.loading
  }

  /** The text all editors show now. */
  get text(): string {
    return this.current
  }

  /** Keep an editor's text in step with the others. Returns a function that detaches it. */
  attach(editor: MarkdownEditor): () => void {
    this.editors.add(editor)
    return () => this.editors.delete(editor)
  }

  /** `from` was edited by the person: copy the text into the other editors and save soon. */
  edited(from: MarkdownEditor | undefined, text: string): void {
    this.current = text
    for (const editor of this.editors) if (editor !== from) editor.setDoc(text)
    this.dirty = true
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined
      void this.save()
    }, this.saveDelay)
  }

  /** Make `text` the note's text, for something other than an editor that changed it: every editor takes it, and it is saved soon. */
  replace(text: string): void {
    if (text !== this.current) this.edited(undefined, text)
  }

  /** The file was renamed: every editor keeps editing it under the new path. */
  moved(path: string): void {
    this.path = path
    for (const editor of this.editors) editor.setDocPath('/' + path)
  }

  /** Whether there are edits not in the file yet. */
  get unsaved(): boolean {
    return this.dirty || this.saving !== undefined
  }

  /** Save now if there are unsaved edits. */
  async flush(): Promise<void> {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    if (this.saving) await this.saving
    if (this.dirty) await this.save()
  }

  private async save(): Promise<void> {
    if (this.saving) {
      await this.saving
      if (!this.dirty) return
    }
    if (!this.file) return
    let text = this.text
    this.saving = (async () => {
      await this.takeFile()
      text = this.text
      this.dirty = false
      const bytes = saveMarkdownFile(text, this.file!)
      try {
        await this.ctx.fs.write(this.path, bytes)
        this.file = openMarkdownFile(bytes)
      } catch (error) {
        this.dirty = true
        this.ctx.logger('markdown').warn('could not save %s: %s', this.path, error)
      }
    })()
    try {
      await this.saving
    } finally {
      this.saving = undefined
    }
    if (this.text !== text) this.dirty = true
  }

  /**
   * Another client or program changed the file: every editor shows the new
   * content in place (caret and scroll stay), with the edits not saved yet
   * put on it.
   */
  async followChange(): Promise<void> {
    // a save looks at the file itself
    if (!this.saving) await this.takeFile()
  }

  private async takeFile(): Promise<void> {
    let bytes: Uint8Array
    try {
      bytes = await this.ctx.fs.read(this.path)
    } catch {
      return
    }
    if (!this.file || sameBytes(bytes, this.file.bytes)) return
    const base = this.file.text
    this.file = openMarkdownFile(bytes)
    if (this.dirty) this.ahead = { file: base, editors: this.current }
    this.current = this.dirty ? mergeText(base, this.current, this.file.text) : this.file.text
    for (const editor of this.editors) editor.setDoc(this.current)
  }

  /**
   * An agent changed the file that had `original` in it. What the person had
   * written by then and not saved is not the agent's doing: the text it is
   * told from has it too.
   */
  originalOf(original: string): string {
    return this.ahead?.file === original ? this.ahead.editors : original
  }
}

/**
 * The open Markdown files (`ctx.markdownFiles`): one `MarkdownFileModel` per
 * path, shared by every view of that file, so two editors on one note never
 * write it separately. Views take a model with `acquire` and give it back
 * with `release`; the model saves and goes when the last one lets go.
 */
export class MarkdownFiles extends Service {
  static inject = ['fs']

  private models = new Map<string, MarkdownFileModel>()

  constructor(
    ctx: Context,
    private options: { saveDelay?: number } = {},
  ) {
    super(ctx, 'markdownFiles')
    ctx.on('fs/changed', (changes) => this.followChanges(changes))
    ctx.on('client/saving', () => this.saveAll())
  }

  /** The model of `path`, held until `release`. */
  acquire(path: string): MarkdownFileModel {
    let model = this.models.get(path)
    if (!model) {
      model = new MarkdownFileModel(this.ctx, path, this.options.saveDelay ?? 300)
      this.models.set(path, model)
    }
    model.users++
    return model
  }

  /** Let go of a model: the last view to do so saves its edits and drops it. */
  async release(model: MarkdownFileModel): Promise<void> {
    if (--model.users > 0) return
    await model.flush()
    if (model.users === 0 && this.models.get(model.path) === model) this.models.delete(model.path)
  }

  /** The text of a note as its editors have it now, or as the file has it when none is open. */
  async read(path: string): Promise<string> {
    const open = this.models.get(path)
    return open ? open.load().then(() => open.text) : openMarkdownFile(await this.ctx.fs.read(path)).text
  }

  /** Replace a note's text, in the editors that show it too, keeping how the file is written (line endings, byte order mark). */
  async write(path: string, text: string): Promise<void> {
    const model = this.acquire(path)
    try {
      await model.load()
      model.replace(text)
    } finally {
      await this.release(model)
    }
    if (model.users === 0 && model.unsaved) throw new Error(`not saved: ${path}`)
  }

  /** Save every open file now. Rejects when one could not be. */
  private async saveAll(): Promise<void> {
    const models = [...this.models.values()]
    await Promise.all(models.map((model) => model.flush()))
    const left = models.filter((model) => model.unsaved)
    if (left.length > 0) throw new Error(`not saved: ${left.map((model) => model.path).join(', ')}`)
  }

  /** The models open now, by path (for tests). */
  open(): string[] {
    return [...this.models.keys()]
  }

  private followChanges(changes: FsChange[]): void {
    for (const change of changes) {
      if (change.kind === 'rename' && change.oldPath !== undefined) {
        const from = change.oldPath
        for (const [path, model] of [...this.models]) {
          if (!within(path, from)) continue
          const to = change.path + path.slice(from.length)
          this.models.delete(path)
          this.models.set(to, model)
          model.moved(to)
        }
      } else if (change.kind === 'modify' || change.kind === 'create') {
        void this.models.get(change.path)?.followChange()
      }
    }
  }
}
