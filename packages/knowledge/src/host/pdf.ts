import type * as PdfJs from 'pdfjs-dist/legacy/build/pdf.mjs'

/** A piece of text pdf.js places on a page. */
interface TextItem {
  str: string
  transform: number[]
  hasEOL?: boolean
}

/** Pieces within this many points of one another in height are on one line. */
const LINE_HEIGHT_SLACK = 4

const isTextItem = (item: unknown): item is TextItem =>
  typeof item === 'object' &&
  item !== null &&
  typeof (item as TextItem).str === 'string' &&
  Array.isArray((item as TextItem).transform) &&
  (item as TextItem).transform.length >= 6

/** The text of a page, its pieces put back into lines by where they are. */
export function pageItemsToText(items: unknown[]): string {
  const positioned = items
    .filter(isTextItem)
    .map((item) => ({ str: item.str, x: item.transform[4] ?? 0, y: item.transform[5] ?? 0, hasEOL: item.hasEOL === true }))
    .sort((a, b) => b.y - a.y || a.x - b.x)
  const lines: string[][] = []
  let line: typeof positioned = []
  let lastY: number | null = null
  const flush = () => {
    if (line.length === 0) return
    lines.push(line.sort((a, b) => a.x - b.x).map((piece) => piece.str))
    line = []
  }
  for (const piece of positioned) {
    if (piece.hasEOL) {
      line.push(piece)
      flush()
      lastY = null
      continue
    }
    if (lastY !== null && Math.abs(piece.y - lastY) > LINE_HEIGHT_SLACK) flush()
    line.push(piece)
    lastY = piece.y
  }
  flush()
  return lines.map((parts) => parts.join(' ').trim()).join('\n')
}

// The same pinned version as the whiteboard's viewer. Loaded with the first PDF.
let engine: Promise<typeof PdfJs> | null = null

function loadEngine() {
  return (engine ??= (async () => {
    // pdf.js makes these as it loads, for drawing. Reading text draws nothing, and without them it would
    // look for a native canvas package, which a published build does not have
    const globals = globalThis as Record<string, unknown>
    for (const name of ['DOMMatrix', 'ImageData', 'Path2D']) globals[name] ??= class {}
    // pdf.js looks its worker up by a path that a bundled host does not have
    // @ts-expect-error pdf.js ships no types for its worker
    const worker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
    ;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker
    return import('pdfjs-dist/legacy/build/pdf.mjs')
  })())
}

export interface PdfPage {
  page: number
  text: string
}

export async function extractPdfPages(data: Uint8Array, signal?: AbortSignal): Promise<PdfPage[]> {
  const pdfjs = await loadEngine()
  // pdf.js takes the buffer it is given as its own
  const task = pdfjs.getDocument({ data: data.slice(), verbosity: pdfjs.VerbosityLevel.ERRORS })
  try {
    const document = await task.promise
    const pages: PdfPage[] = []
    for (let number = 1; number <= document.numPages; number++) {
      signal?.throwIfAborted()
      const content = await (await document.getPage(number)).getTextContent()
      pages.push({ page: number, text: pageItemsToText(content.items) })
    }
    return pages
  } finally {
    await task.destroy()
  }
}
