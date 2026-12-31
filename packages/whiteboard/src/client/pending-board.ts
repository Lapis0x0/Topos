import { Observable, type PendingEditsClient } from '@topos/core/client'
import { NO_MARKS, boardEdits, withPersonsEdit, type BoardEditCounts, type BoardMarks } from '../domain/agentEdits.ts'
import { parseBoard, serializeBoard, type Board } from '../domain/fileFormat.ts'
import { boardShape, fileShape } from '../domain/groupFold.ts'
import { boardChanges } from '../domain/mergeBoards.ts'
import type { BoardFile } from '../stores/boardFiles.ts'
import type { WhiteboardCanvas } from '../ui/canvas.ts'

/** What an agent changed on one open board: marked on it, until the person keeps it or takes it back. */
export class PendingBoard {
  /** Null when nothing is pending. */
  readonly counts = new Observable<BoardEditCounts | null>(null)
  private original: Board | null = null
  private marks: BoardMarks = NO_MARKS
  /** The board when it was last looked at: what differs from it the person did. */
  private seen: Board | null = null
  private readonly stop: () => void

  constructor(
    private readonly edits: PendingEditsClient,
    private readonly canvas: WhiteboardCanvas,
    private readonly file: BoardFile,
  ) {
    this.stop = edits.originals.subscribe(() => this.sync())
  }

  /** What is pending, or the file, changed. */
  sync(): void {
    const text = this.edits.originals.getSnapshot().get(this.file.path)
    const read = text === undefined ? null : parseBoard(this.file.originalOf(text))
    this.original = read?.ok ? boardShape(read.board) : null
    this.show()
  }

  /** The person changed the board. */
  edited(): void {
    const now = this.canvas.fileBoard()
    if (!this.original || !this.seen || !now) return
    const step = boardChanges(this.seen, now)
    if (!step) return
    const hadChanges = this.marks !== NO_MARKS
    this.original = withPersonsEdit(this.original, step, this.marks)
    this.show()
    const left = !hadChanges || this.counts.getSnapshot() !== null
    this.edits.set(this.file.path, left ? serializeBoard(fileShape(this.original)) : null)
  }

  /** Bring what is marked into view. */
  reveal(): void {
    this.canvas.showNodes([...this.marks.nodes])
  }

  keep(): void {
    this.edits.set(this.file.path, null)
  }

  takeBack(): void {
    const now = this.canvas.fileBoard()
    const changes = now && this.original && boardChanges(now, this.original)
    this.edits.set(this.file.path, null)
    if (changes) this.canvas.change(changes)
  }

  dispose(): void {
    this.stop()
  }

  private show(): void {
    this.seen = this.canvas.fileBoard()
    const edits = this.original && this.seen ? boardEdits(this.original, this.seen) : null
    this.marks = edits?.marks ?? NO_MARKS
    this.canvas.mark(this.marks)
    this.counts.set(edits?.counts ?? null)
  }
}
