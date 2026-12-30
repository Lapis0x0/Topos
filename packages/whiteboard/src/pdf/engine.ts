// The PDF engine: pdf.js, which reads and draws, and pdf-lib, which writes
// annotations into a copy. Loaded with the first PDF (./documents.ts).
//
// pdfjs-dist is pinned to exactly 5.4.624: 5.6.83 to 6.2.107 carry
// GHSA-hq66-cqwq-w95j.

import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { createPdfDocument, renderDocument, type PdfEngineDocument } from './document.ts'

export { addAnnotationsToPdf } from './annotations.ts'
export { releaseRenderDocument } from './document.ts'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

/** Files pdf.js asks for by name while it reads a PDF: the standard fonts a PDF may leave out, and decoders for some images. */
const FILES = new Map(
  Object.entries({
    ...import.meta.glob<string>('../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}', {
      query: '?url',
      import: 'default',
      eager: true,
    }),
    ...import.meta.glob<string>('../../node_modules/pdfjs-dist/wasm/*.wasm', { query: '?url', import: 'default', eager: true }),
  }).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]),
)

class AssetFactory {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = FILES.get(filename)
    const response = url === undefined ? undefined : await fetch(url)
    if (!response?.ok) throw new Error(`the PDF engine has no file "${filename}"`)
    return new Uint8Array(await response.arrayBuffer())
  }
}

export function openPdf(bytes: Uint8Array): Promise<PdfEngineDocument> {
  return createPdfDocument(
    pdfjs.getDocument({
      data: bytes,
      // Said explicitly because drawing depends on it: fonts are registered
      // here, and pages are drawn on canvases of this document.
      ownerDocument: renderDocument(),
      useWorkerFetch: false,
      StandardFontDataFactory: AssetFactory,
      WasmFactory: AssetFactory,
    }),
  )
}
