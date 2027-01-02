import type { BoardCacheEvents, RemoteBoardCache } from '../shared/cache.ts'

/**
 * What a board asks of the application around it: files, Markdown, PDFs,
 * menus and the rest, and nothing else. The board's own code (`ui/`,
 * `stores/`) reaches Topos only through this interface; `client/platform`
 * implements it on the services of `ctx`. It is the part of YOLO's module Host
 * API that the whiteboard used, so code carried over from there keeps its
 * shape.
 */
export type Disposer = () => void

/** What the board's keys are bound with; matched against the pressed key (`KeyboardEvent.key`) and its modifiers. */
export type KeymapModifier = 'Mod' | 'Ctrl' | 'Meta' | 'Shift' | 'Alt'

export interface KeymapBinding {
  readonly modifiers: readonly KeymapModifier[]
  /** As `KeyboardEvent.key` names it (`Escape`, `ArrowUp`, `z`). */
  readonly key: string
  /** Return true to consume the key; anything else leaves it to the next binding, then to the application. */
  handler(): boolean | void
}

/** The view a board is shown in. */
export interface BoardViewContext {
  /** What the board builds its DOM in; already in the document. */
  readonly contentEl: HTMLElement
  getFile(): { readonly path: string; readonly basename: string; readonly extension: string } | null
  getDocument(): Document
  getWindow(): Window
  /** The board changed: write it soon (`BoardView.getViewData` says what). */
  requestSave(): void
  /** Bind keys that work while the focus is in this view. Of two bindings for one key the earlier is asked first. */
  registerKeymap(bindings: readonly KeymapBinding[]): Disposer
}

export interface VaultFile {
  readonly kind: 'file'
  readonly path: string
  readonly name: string
  readonly mtime: number
}

export interface VaultFolder {
  readonly kind: 'folder'
  readonly path: string
  readonly name: string
}

export type VaultEntry = VaultFile | VaultFolder

/** One file or folder changed; a folder's move is also told for each file in it. The listing (`getEntry`) already has the change. */
export type VaultEvent =
  | { readonly type: 'create' | 'modify' | 'delete'; readonly entry: VaultEntry }
  | { readonly type: 'rename'; readonly entry: VaultEntry; readonly oldPath: string }

/** A text file as it was read. */
export interface TextSnapshot {
  readonly path: string
  readonly content: string
}

export interface VaultHost {
  getEntry(path: string): VaultEntry | null
  listChildren(folderPath: string): readonly VaultEntry[]
  listMarkdownFiles(): readonly VaultFile[]
  readText(path: string): Promise<string>
  readBinary(path: string): Promise<ArrayBuffer>
  /** The URL that serves the file's bytes to an `<img>`, `<audio>` or `<video>`. */
  getResourceUrl(path: string): string
  /** The file a wikilink names (`note`, `folder/note#heading`), or null when it leads nowhere. */
  resolveLink(linktext: string, sourcePath: string): VaultFile | null
  /** A link to a file as a note would have it. `subpath` starts with `#`. Null when there is no such file. */
  generateLink(path: string, sourcePath: string, subpath?: string, alias?: string): string | null
  /** A free path for a new attachment of the document at `sourcePath`. */
  getAvailableAttachmentPath(fileName: string, sourcePath: string): Promise<string>
  ensureFolder(path: string): Promise<void>
  createText(path: string, content: string): Promise<void>
  createBinary(path: string, content: ArrayBuffer): Promise<void>
  /** Replace a file's text; a note open in an editor takes it too. */
  writeText(path: string, content: string): Promise<void>
  renamePath(oldPath: string, newPath: string): Promise<void>
  trashPath(path: string): Promise<void>
  readTextSnapshot(path: string): Promise<TextSnapshot | null>
  createTextIfAbsent(path: string, content: string): Promise<TextSnapshot | null>
  /** Write over a file only if it still holds what `expected` says; null when it does not. */
  replaceTextIfUnchanged(expected: TextSnapshot, content: string): Promise<TextSnapshot | null>
  /** `scopePath` limits the events to a folder; `''` is the whole vault. */
  subscribe(scopePath: string, listener: (event: VaultEvent) => void): Disposer
}

/** An entry of a context menu. `icon` is a name of `platform/icons.ts`. */
export type MenuItem =
  | {
      readonly kind?: 'item'
      /** Already translated. */
      readonly title: string
      readonly icon?: string
      readonly disabled?: boolean
      onSelect(): void | Promise<void>
    }
  | { readonly kind: 'separator' }

/** A file outside the vault being written, chosen in a save dialog. */
export interface FileSink {
  readonly name: string
  write(chunk: Uint8Array): Promise<void>
  close(): Promise<void>
  abort(): Promise<void>
}

export interface SaveFileOptions {
  /** With its extension. */
  readonly suggestedName: string
  readonly filters?: readonly { readonly name: string; readonly extensions: readonly string[] }[]
}

/** Renders Markdown once into an element. */
export interface MarkdownRenderer {
  render(markdown: string, container: HTMLElement, sourcePath: string): Promise<void>
  unload(): void
}

/**
 * A whole note, read-only and scrollable, with only what is in sight built.
 * Positions are source lines, whole or fractional (12.5: half of line 12 is
 * above the top edge), so they carry over to a `CardEditor`.
 */
export interface CardContentView {
  setValue(text: string): void
  getScrollLine(): number
  /** The first line of the block at the top edge, and how many of the view's own pixels of it are above the edge. */
  getReadingPosition(): { readonly line: number; readonly offset: number }
  /** `onSettled` runs once the view shows that line. */
  scrollToLine(line: number, onSettled?: () => void): void
  scrollTo(line: number, offset: number, onSettled?: () => void): void
  destroy(): void
}

export interface CardContentViewOptions {
  readonly container: HTMLElement
  /** What links in the text resolve against. */
  readonly sourcePath: string
  readonly value: string
}

/** The Markdown editor of one card. */
export interface CardEditor {
  getValue(): string
  setValue(text: string): void
  focus(): void
  blur(): void
  hasFocus(): boolean
  getScrollLine(): number
  /** Put `line` at the top, with the caret on it. */
  openAtLine(line: number): void
  /** How many of the editor's own pixels the top edge is below the start of `line`. */
  getScrollOffset(line: number): number
  openAt(line: number, offset: number): void
  destroy(): void
}

export interface CardEditorOptions extends CardContentViewOptions {
  /**
   * The note the text is, for a card that shows one: the editor is then one
   * more editor on that note, sharing its text and its saving with every
   * other. Absent for text the board itself holds.
   */
  readonly notePath?: string
  readonly onChange?: (text: string) => void
  readonly onBlur?: (text: string) => void
}

export interface UiHost {
  notice(message: string): void
  confirm(options: { readonly title: string; readonly message: string; readonly ctaText?: string }): Promise<boolean>
  /** `sections`: each top-level block in an element of its own that says how many blank lines follow it. */
  createMarkdownRenderer(options?: { readonly sections?: boolean }): MarkdownRenderer
  createMarkdownContentView(options: CardContentViewOptions): CardContentView
  createMarkdownEditor(options: CardEditorOptions): CardEditor
  /** Open a menu where the event happened, or at a point of an element. */
  showMenu(
    at: { readonly target: EventTarget | null; readonly clientX: number; readonly clientY: number },
    items: readonly MenuItem[],
  ): void
  /** The vault files and folders a drag carries. */
  resolveDropEntries(event: DragEvent): readonly VaultEntry[]
  openFileAt(location: { readonly path: string; readonly newLeaf?: boolean }): Promise<boolean>
  /** Whether `saveFile` works here. */
  canSaveFile(): boolean
  /** Ask where to save a file. Null when cancelled. */
  saveFile(options: SaveFileOptions): Promise<FileSink | null>
}

/** Files of the plugin's own, by key (`folder/name`). */
export interface PrivateScope {
  readText(key: string): Promise<string | null>
  readBinary(key: string): Promise<ArrayBuffer | null>
  readJson<T = unknown>(key: string): Promise<T | null>
  writeText(key: string, value: string): Promise<void>
  writeBinary(key: string, value: ArrayBuffer): Promise<void>
  writeJson(key: string, value: unknown): Promise<void>
  listEntries(folder?: string): Promise<{ readonly files: readonly string[]; readonly folders: readonly string[] }>
  removeFile(key: string): Promise<boolean>
  /** Remove a file, or a folder with everything in it. */
  remove(key: string): Promise<void>
}

/** A worker answering calls: `{ id, method, payload }` in, `{ id, result }` or `{ id, error }` out. */
export interface HostWorker {
  call<T = unknown>(method: string, payload?: unknown): Promise<T>
  terminate(): void
}

/** A line saying what a board is busy with in the background. */
export interface BackgroundActivity {
  readonly id: string
  readonly title: string
  readonly detail?: string
  readonly status: 'running'
}

/** `[x, y]`: PDF user space (points, y up) or viewport CSS pixels (y down). */
export type PdfPoint = readonly [x: number, y: number]

/** Two opposite corners in PDF user space, in any order. */
export type PdfRect = readonly [x1: number, y1: number, x2: number, y2: number]

export type PdfTask<T> = Readonly<{
  /** Rejects with an `AbortError` `DOMException` once cancelled. */
  promise: Promise<T>
  cancel(): void
}>

/**
 * The `a,b,c,d` of Obsidian's native `[[x.pdf#page=N&selection=a,b,c,d]]`
 * link: start span index, offset in it, end span index, (exclusive) offset in
 * it — spans being the page's text-layer spans, numbered by their `data-idx`.
 * A tuple produced by `describeRange` resolves back to the same text through
 * `createRange`; a tuple written by Obsidian's own viewer names the same text
 * as long as both pdf.js versions split the page into the same items.
 */
export type PdfSelectionTuple = readonly [startIndex: number, startOffset: number, endIndex: number, endOffset: number]

export type PdfTextSelection = Readonly<{
  pageNumber: number
  /** The selected text, `\n` at the page's line breaks, Unicode-normalized. */
  text: string
  /**
   * One quadrilateral per visual line, 8 numbers each — top-left, top-right,
   * bottom-left, bottom-right as seen on screen — in PDF user space, the
   * order PDF Highlight annotations use.
   */
  quadPoints: readonly number[]
  tuple: PdfSelectionTuple
}>

export type PdfTextLayer = Readonly<{
  pageNumber: number
  /**
   * The part of `range` (usually the window selection's range) that lies in
   * this layer, or null when none does. A selection across several pages is
   * described one layer at a time.
   */
  describeRange(range: Range): PdfTextSelection | null
  /**
   * The DOM range a tuple names in this layer — to select it, scroll to it,
   * or feed it to `describeRange` for its quad points — or null when it names
   * no text here.
   */
  createRange(tuple: PdfSelectionTuple): Range | null
  /** Re-lays the spans out for a new scale without refetching page text. */
  setScale(scale: number): void
  /** Cancels a pending build and empties the container. */
  destroy(): void
}>

/** One text content item of a page: the text of one text-layer span. */
export type PdfTextItem = Readonly<{
  /** Exactly the span's text — not normalized, so offsets into it are the
   * offsets a selection tuple uses. */
  text: string
  /** A line ends after this item (pdf.js's `hasEOL`). */
  endsLine: boolean
}>

/**
 * One page. `scale` is CSS pixels per PDF unit everywhere, and a page drawn
 * with `render`, a text layer built with `renderTextLayer`, and the point
 * conversions all agree whenever they are given the same scale.
 */
export type PdfPage = Readonly<{
  pageNumber: number
  /** Size at scale 1, the page's own rotation applied. */
  width: number
  height: number
  rotation: 0 | 90 | 180 | 270
  /**
   * Draws the page into `canvas`. Only the backing store is sized — to
   * `width * scale * pixelRatio`, the ratio defaulting to the
   * `devicePixelRatio` of the canvas's own window and lowered when the
   * canvas would be too large (the ratio used is returned); the canvas's CSS
   * size stays with the caller. The canvas keeps its previous picture until
   * the new one is complete, and a later render into the same canvas cancels
   * an earlier one still running.
   */
  render(
    options: Readonly<{
      canvas: HTMLCanvasElement
      scale: number
      pixelRatio?: number
    }>,
  ): PdfTask<Readonly<{ pixelRatio: number }>>
  /**
   * Builds the selectable text layer into `container`, which is emptied
   * first and should sit over the drawn page at the same CSS size. The host
   * styles it (the `topos-pdf-text-layer` class it adds).
   */
  renderTextLayer(options: Readonly<{ container: HTMLElement; scale: number }>): PdfTask<PdfTextLayer>
  /** PNG bytes of `rect` rendered at `scale` (one pixel per CSS pixel). */
  renderRegion(rect: PdfRect, options: Readonly<{ scale: number }>): Promise<ArrayBuffer>
  toViewportPoint(point: PdfPoint, scale: number): PdfPoint
  toPdfPoint(point: PdfPoint, scale: number): PdfPoint
  /**
   * Lets go of what drawing this page left in memory — its parsed drawing
   * operations and decoded images — once no render of it is running (a
   * running one frees them when it ends). The page stays usable; the next
   * render parses it again. For a reader to call on pages it has scrolled
   * far away from: without it a long document keeps every page it ever drew.
   */
  cleanup(): void
  /**
   * The page's text without building a text layer: one item per text-layer
   * span, in `data-idx` order, so item `i` at character offset `k` is
   * `(i, k)` in a selection tuple — what `createRange` on the page's layer
   * resolves once it is built. For searching a document whose pages are
   * not all laid out. Fetched once per page and kept with the document.
   */
  getTextItems(): Promise<readonly PdfTextItem[]>
}>

export type PdfDocument = Readonly<{
  path: string
  pageCount: number
  getPage(pageNumber: number): Promise<PdfPage>
  /**
   * True once the file at `path` was modified, renamed or deleted.
   * A stale document still answers for the bytes it was opened from; `open`
   * the path again for the current file.
   */
  isStale(): boolean
  /** Called once, when the document becomes stale. */
  subscribe(listener: () => void): () => void
  /** Idempotent; also done for every open document when the plugin unloads. */
  release(): void
}>

/**
 * A standard PDF annotation for `addAnnotations` to write, which any PDF
 * viewer shows. Geometry is the page's PDF user space — the space
 * `describeRange` and `toPdfPoint` answer in — so the page's rotation and box
 * offsets need no handling by the caller.
 */
export type PdfFileAnnotation = Readonly<
  (
    | {
        /** A text highlight (`/Highlight`), painted opaque with a multiply
         * blend, like a highlighter pen: for a translucent look, pass a
         * lighter colour (opacity is not written — viewers disagree on how
         * to apply it). */
        type: 'highlight'
        /** Eight numbers per line, as `describeRange` gives them. */
        quadPoints: readonly number[]
      }
    | {
        /** A rectangle outline (`/Square`) drawn just outside `rect`. */
        type: 'square'
        rect: PdfRect
        /** In PDF units; default 1. */
        borderWidth?: number
      }
  ) & {
    /** 1-based. */
    page: number
    /** `#rrggbb`. */
    color: string
    /** The annotation's note, shown by viewers as its comment. */
    contents?: string
    author?: string
    /** Written as the annotation's name (`/NM`): the caller's own id. */
    id?: string
    /** ISO 8601. */
    createdAt?: string
    modifiedAt?: string
  }
>

export type PdfHost = Readonly<{
  /**
   * Opens the PDF at a vault path. Every call returns its own handle, to be
   * released; handles to the same unchanged file share one parsed document.
   * Rejects when the file cannot be read or parsed. The engine itself loads
   * with the first PDF.
   */
  open(filePath: string): Promise<PdfDocument>
  /**
   * The bytes of a new PDF: `pdf` with `annotations` added as standard PDF
   * annotations, after each page's existing ones, each with its own
   * appearance so it looks the same in every viewer. Nothing is written to
   * the vault and `pdf` is left as it was — saving the copy is the caller's.
   * Rejects when an annotation is malformed (none is written then), when the
   * document cannot be rewritten (encrypted or damaged).
   */
  addAnnotations(pdf: ArrayBuffer, annotations: readonly PdfFileAnnotation[]): Promise<ArrayBuffer>
}>

/** A formula to lay out: TeX, inline (`$…$`) or display (`$$…$$`). */
export type MathRequest = Readonly<{ tex: string; display: boolean }>

/**
 * A formula as Obsidian's MathJax lays it out in a note, in ems of the text
 * around it: the same MathJax and font, output as shapes rather than HTML.
 * Lengths are in ems; y runs down from the baseline.
 */
export type MathLayout = Readonly<{
  /** Its outlines, each once, as SVG path data: a glyph's in font units —
   * a thousand to the em, y up — and a rule's or stroke's as drawn. A
   * shape names one by index. */
  paths: readonly string[]
  /** What it breaks into: inline math may break between pieces, where
   * MathJax would wrap it; display math is one piece. */
  pieces: readonly MathPiece[]
}>

export type MathPiece = Readonly<{
  width: number
  /** Above the baseline. */
  height: number
  /** Below the baseline. */
  depth: number
  /** After it, the room left when the line goes on past it, or a break
   * the TeX asks for (`\\`); 0 after the last. */
  after: number | 'newline'
  shapes: readonly MathShape[]
}>

export type MathShape =
  | Readonly<{
      kind: 'path'
      path: number
      /** From the path's units to the piece's, as SVG's `matrix(a b c d e
       * f)`: a glyph's own scale, stretched for a tall bracket or a long
       * arrow, and where its origin is, from the piece's left on the
       * baseline. */
      transform: readonly [number, number, number, number, number, number]
      /** Null: the text's own colour. */
      color: string | null
    }>
  | Readonly<{
      kind: 'rect'
      x: number
      y: number
      width: number
      height: number
      color: string | null
    }>
  | Readonly<{
      /** Text the math font has no glyph for (`\text{中文}`), set in a
       * text font. */
      kind: 'text'
      text: string
      x: number
      y: number
      size: number
      family: string
      italic: boolean
      bold: boolean
      color: string | null
    }>

/** A model that answers a request with text, without tools. */
export interface WriterHost {
  /** Whether there are models here at all; where there are none, nothing offers to write. */
  isAvailable(): boolean
  /** Whether one is set up. When not, the person is told where to choose one. */
  isReady(): boolean
  /** The answer, piece by piece. Fails with an `Error` whose message is for the person. */
  write(request: { readonly system: string; readonly prompt: string; readonly signal: AbortSignal }): AsyncIterable<string>
}

export interface BoardHost {
  readonly vault: VaultHost
  readonly ui: UiHost
  readonly pdf: PdfHost
  readonly writer: WriterHost
  readonly math: {
    /** Each formula laid out as shapes, in order; null for one that cannot be. */
    layout(requests: readonly MathRequest[]): Promise<readonly (MathLayout | null)[]>
  }
  /** What is kept on this device of what was made for boards. */
  readonly cache: RemoteBoardCache
  /** Hear of images on the web whose size or bytes another card or window brought, or that were let go of. */
  onWebImages(listener: (change: BoardCacheEvents['whiteboard/web-images']) => void): () => void
  readonly background: {
    upsert(activity: BackgroundActivity): void
    remove(id: string): void
  }
  readonly paths: {
    /** Run one operation of a namespace at a time. */
    runExclusive<T>(namespace: string, operation: () => T | PromiseLike<T>): Promise<T>
  }
  readonly privateStorage: {
    /** Travels with the vault. */
    readonly synchronized: PrivateScope
    /** Stays on this device. */
    readonly deviceLocal: PrivateScope
  }
  readonly workers: {
    create(): HostWorker
    /** Names the typesetter's code: what one build typeset is not used by another. */
    readonly version: string
  }
  /** The board's text for `key` in the current language; `fallback`, else the key, when there is none. */
  t(key: string, fallback?: string): string
}
