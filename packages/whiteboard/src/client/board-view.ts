import { extname, matchesHotkey, stem } from '@topos/core/client'
import { boardText, nodeAtLine } from '../domain/boardText.ts'
import type { BoardViewContext, KeymapBinding } from '../platform/types.ts'
import type { WhiteboardCanvas } from '../ui/canvas.ts'
import type { BoardFile, BoardFileView } from '../stores/boardFiles.ts'
import type { PendingBoard } from './pending-board.ts'
import type { Whiteboard } from './service.ts'

const hotkeyOf = ({ modifiers, key }: KeymapBinding) => [...modifiers, key].join('+')

/** One board shown in one tab: its canvas, its keys, and its file. */
export class BoardView {
  readonly canvas: WhiteboardCanvas
  readonly pending: PendingBoard
  /** The board as its file sees it. */
  private readonly shown: BoardFileView
  private readonly file: BoardFile
  private readonly bindings = new Set<readonly KeymapBinding[]>()
  private readonly cleanups: (() => void)[] = []
  private disposed = false

  constructor(
    private readonly boards: Whiteboard,
    private readonly element: HTMLElement,
    path: string,
  ) {
    this.file = boards.files.get(path)
    this.canvas = boards.canvas(this.context())
    this.pending = boards.pending(this.canvas, this.file)
    this.cleanups.push(() => this.pending.dispose())
    this.shown = {
      setViewData: (text) => {
        this.canvas.followViewData(text)
        this.pending.sync()
      },
      getViewData: () => this.canvas.getViewData(),
    }
    this.cleanups.push(boards.open.add(this.canvas))
    const listen = <K extends keyof HTMLElementEventMap>(type: K, on: (event: HTMLElementEventMap[K]) => void, capture = false) => {
      element.addEventListener(type, on, capture)
      this.cleanups.push(() => element.removeEventListener(type, on, capture))
    }
    // "the current board", for actions that take the board last worked on
    const touch = () => boards.open.touch(this.canvas)
    listen(
      'pointerdown',
      () => {
        touch()
        // a press that starts a gesture leaves the focus where it was; the board's keys need it here
        if (!element.contains(element.ownerDocument.activeElement)) this.canvas.focus()
      },
      true,
    )
    listen('focusin', touch)
    listen('keydown', (event) => this.onKey(event))
    const resize = new ResizeObserver(() => {
      if (element.offsetWidth > 0) this.canvas.onResize()
    })
    resize.observe(element)
    this.cleanups.push(() => resize.disconnect())
  }

  /** Read the file and show it. Rejects with the read error. */
  async open(): Promise<void> {
    await this.file.open(this.shown)
    if (this.disposed) await this.file.close(this.shown)
  }

  /** Go to the card that line `line` of the board's text is on (domain/boardText.ts). */
  reveal(line: number): void {
    const id = nodeAtLine(boardText(this.canvas.getViewData()), line)
    if (id !== null) this.canvas.showNode(id)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const cleanup of this.cleanups.splice(0)) cleanup()
    const { file, boards } = this
    this.canvas.finishGenerations()
    void file
      .close(this.shown)
      .catch((error: unknown) => boards.report('board write', error))
      .then(() => boards.files.drop(file))
    this.canvas.dispose()
  }

  private onKey(event: KeyboardEvent): void {
    // a key the editor or a field has used, or an input method is composing with
    if (event.defaultPrevented || event.isComposing) return
    // the scope entered last is the innermost
    for (const group of [...this.bindings].reverse()) {
      for (const binding of group) {
        if (!matchesHotkey(event, hotkeyOf(binding)) || binding.handler() !== true) continue
        event.preventDefault()
        event.stopPropagation()
        return
      }
    }
  }

  private context(): BoardViewContext {
    const { element, file } = this
    return {
      contentEl: element,
      getFile: () => ({ path: file.path, basename: stem(file.path), extension: extname(file.path) }),
      getDocument: () => element.ownerDocument,
      getWindow: () => element.ownerDocument.defaultView!,
      requestSave: () => {
        file.requestSave()
        this.pending.edited()
      },
      registerKeymap: (bindings) => {
        this.bindings.add(bindings)
        return () => this.bindings.delete(bindings)
      },
    }
  }
}
