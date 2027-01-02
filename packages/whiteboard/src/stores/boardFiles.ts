import { parseBoard, serializeBoard } from '../domain/fileFormat.ts'
import { mergeBoards } from '../domain/mergeBoards.ts'
import type { BoardHost } from '../platform/types.ts'

/** How long after a change a board is written. */
const SAVE_DELAY_MS = 1000

/** One view of a board file, as its file sees it (the canvas implements it). */
export interface BoardFileView {
  /** Show what the file holds now. */
  setViewData(text: string): void
  /** What the file should hold: what the view shows, with what is being typed or moved right now. */
  getViewData(): string
}

/**
 * A board file open as a page: read once, shown by every view of it, and
 * written a moment after a change. What another program writes meanwhile is
 * not lost: the views' changes are put on what the file now holds.
 *
 * The views share the board itself through `BoardDocuments`; this keeps the
 * bytes, so that one file has one saver however many views it has.
 */
export class BoardFile {
  private readonly views = new Set<BoardFileView>()
  /** The file as last read or written here. */
  private disk: string | null = null
  private dirty = false
  /** The file another program last wrote over, and what the views had made of it by then. */
  private ahead?: { file: string; views: string }
  private timer: ReturnType<typeof setTimeout> | undefined
  /** Reads and writes, one after another. */
  private queue: Promise<void> = Promise.resolve()

  constructor(
    public path: string,
    private readonly host: BoardHost,
    private readonly reportError: (stage: string, error: unknown) => void,
  ) {}

  get used(): boolean {
    return this.views.size > 0
  }

  get unsaved(): boolean {
    return this.dirty
  }

  /**
   * Show the file in `view`, now and as it changes, if it is still `wanted`
   * once it has been read: a view closed by then would come back to life with
   * it. Rejects when it cannot be read.
   */
  async open(view: BoardFileView, wanted: () => boolean = () => true): Promise<void> {
    // what another view has not written yet is part of the board too
    await this.flush()
    await this.run(async () => {
      if (!wanted()) return
      const text = await this.host.vault.readText(this.path)
      if (!wanted()) return
      const known = this.disk
      this.disk = text
      this.views.add(view)
      if (known !== null && known !== text) for (const other of this.views) other.setViewData(text)
      else view.setViewData(text)
    })
  }

  /** Let go of `view`, writing first what it changed. */
  async close(view: BoardFileView): Promise<void> {
    if (!this.views.has(view)) return
    // taken now: the view is about to go
    const text = view.getViewData()
    this.views.delete(view)
    if (!this.dirty && !this.movedOnly(text)) this.dirty = true
    if (!this.dirty) return
    clearTimeout(this.timer)
    await this.run(() => this.write(text))
  }

  requestSave(): void {
    this.dirty = true
    if (this.timer !== undefined) return
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS)
  }

  /** Write now what is not written yet. */
  async flush(): Promise<void> {
    clearTimeout(this.timer)
    this.timer = undefined
    await this.run(async () => {
      const [view] = this.views
      if (this.dirty && view) await this.write(view.getViewData(), view)
    })
  }

  /** The file changed on disk, by this or by something else. */
  follow(): Promise<void> {
    return this.run(async () => {
      const [view] = this.views
      if (!view) return
      const snapshot = await this.host.vault.readTextSnapshot(this.path)
      if (!snapshot || snapshot.content === this.disk) return
      // a card being typed in tells of its text only now and then
      const text = view.getViewData()
      if (this.dirty || !this.movedOnly(text)) return this.write(text, view)
      this.disk = snapshot.content
      for (const shown of this.views) shown.setViewData(snapshot.content)
    })
  }

  /** An agent changed the file that had `original` in it: with what the person had changed and not saved by then, which is not its doing. */
  originalOf(original: string): string {
    return this.ahead?.file === original ? this.ahead.views : original
  }

  private run(step: () => Promise<void>): Promise<void> {
    const done = this.queue.then(step)
    this.queue = done.catch(() => {})
    return done
  }

  /** Whether `text` differs from the file only in where the board is looked at: that alone is not worth writing a file for. */
  private movedOnly(text: string): boolean {
    if (text === this.disk || this.disk === null) return true
    const mine = parseBoard(text)
    const theirs = parseBoard(this.disk)
    if (!mine.ok || !theirs.ok) return true
    return serializeBoard({ ...theirs.board, camera: mine.board.camera }) === text
  }

  /** `view` is where `text` is from, if it is still open: it may have gone on since. */
  private async write(text: string, view?: BoardFileView): Promise<void> {
    this.dirty = false
    if (text === this.disk) return
    try {
      const written = await this.host.vault.replaceTextIfUnchanged({ path: this.path, content: this.disk ?? '' }, text)
      if (written) {
        this.disk = text
        return
      }
      const theirs = await this.host.vault.readTextSnapshot(this.path)
      if (theirs) {
        const mine = view?.getViewData() ?? text
        this.ahead = { file: this.disk ?? '', views: mine }
        const merged = mergeBoards(this.disk ?? '', mine, theirs.content)
        this.disk = theirs.content
        for (const shown of this.views) shown.setViewData(merged)
        await this.write(merged)
      }
    } catch (error) {
      this.dirty = true
      this.reportError('board write', error)
    }
  }
}

/** The board files open as pages, one `BoardFile` each. */
export class BoardFiles {
  private readonly files = new Map<string, BoardFile>()
  private readonly unsubscribe: () => void

  constructor(
    private readonly host: BoardHost,
    private readonly reportError: (stage: string, error: unknown) => void,
  ) {
    this.unsubscribe = host.vault.subscribe('', (event) => {
      if (event.entry.kind !== 'file') return
      if (event.type === 'rename') {
        const file = this.files.get(event.oldPath)
        if (!file) return
        this.files.delete(event.oldPath)
        file.path = event.entry.path
        this.files.set(file.path, file)
      } else if (event.type !== 'delete') {
        this.files
          .get(event.entry.path)
          ?.follow()
          .catch((error: unknown) => reportError('board read', error))
      }
    })
  }

  get(path: string): BoardFile {
    let file = this.files.get(path)
    if (!file) {
      file = new BoardFile(path, this.host, this.reportError)
      this.files.set(path, file)
    }
    return file
  }

  /** Forget a file no view shows any more. */
  drop(file: BoardFile): void {
    if (!file.used && this.files.get(file.path) === file) this.files.delete(file.path)
  }

  /** Write every open board now. Rejects when one could not be. */
  async flush(): Promise<void> {
    const files = [...this.files.values()]
    await Promise.all(files.map((file) => file.flush()))
    const left = files.filter((file) => file.unsaved)
    if (left.length > 0) throw new Error(`not saved: ${left.map((file) => file.path).join(', ')}`)
  }

  dispose(): void {
    this.unsubscribe()
  }
}
