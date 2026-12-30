import { type Board, parseBoard, serializeBoard } from '../domain/fileFormat.ts'
import { applyChanges, changesBetween } from '../domain/portals.ts'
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

  /** Show the file in `view`, now and as it changes. Rejects when it cannot be read. */
  async open(view: BoardFileView): Promise<void> {
    // what another view has not written yet is part of the board too
    await this.flush()
    await this.run(async () => {
      const text = await this.host.vault.readText(this.path)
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
      if (this.dirty && view) await this.write(view.getViewData())
    })
  }

  /** The file changed on disk, by this or by something else. */
  follow(): Promise<void> {
    return this.run(async () => {
      const [view] = this.views
      if (!view) return
      const snapshot = await this.host.vault.readTextSnapshot(this.path)
      if (!snapshot || snapshot.content === this.disk) return
      if (this.dirty) return this.write(view.getViewData())
      this.disk = snapshot.content
      for (const shown of this.views) shown.setViewData(snapshot.content)
    })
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

  private async write(text: string): Promise<void> {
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
        const merged = mergeBoards(this.disk ?? '', text, theirs.content)
        this.disk = theirs.content
        for (const view of this.views) view.setViewData(merged)
        await this.write(merged)
      }
    } catch (error) {
      this.dirty = true
      this.reportError('board write', error)
    }
  }
}

/**
 * `mine`, a board made from `base`, put on `theirs`, what something else made
 * of `base` meanwhile. Where both changed one card, mine stands. A file that
 * is not a board now (caught half written) is written over with mine.
 */
export function mergeBoards(base: string, mine: string, theirs: string): string {
  const [from, to, onto] = [base, mine, theirs].map((text) => parseBoard(text))
  if (!from?.ok || !to?.ok || !onto?.ok || theirs.trim() === '') return mine
  const changes = changesBetween({ board: from.board, portals: new Map() }, sameWhereEqual(from.board, to.board), '').get('')
  const board = changes ? applyChanges(onto.board, changes) : onto.board
  return serializeBoard({ ...board, camera: to.board.camera })
}

/** `next` with every node and edge that is as it was in `before` being the same object: changes are told by identity. */
function sameWhereEqual(before: Board, next: Board): Board {
  const keep = <T extends { id: string }>(was: readonly T[], is: readonly T[]): T[] => {
    const known = new Map(was.map((item) => [item.id, item]))
    return is.map((item) => {
      const old = known.get(item.id)
      return old && JSON.stringify(old) === JSON.stringify(item) ? old : item
    })
  }
  return { ...next, nodes: keep(before.nodes, next.nodes), edges: keep(before.edges, next.edges) }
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
