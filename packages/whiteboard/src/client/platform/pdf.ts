import type { Context } from '@topos/cordis'
import { isWithin } from '@topos/core/client'
import { PdfDocuments } from '../../pdf/documents.ts'
import type * as EngineModule from '../../pdf/engine.ts'
import type { PdfHost } from '../../platform/types.ts'

type Engine = typeof EngineModule

/** `BoardHost.pdf`: PDFs of the vault, on an engine loaded with the first one. */
export function createPdfHost(ctx: Context): PdfHost {
  let engine: Promise<Engine> | undefined
  const load = () =>
    (engine ??= import('../../pdf/engine.ts').catch((error: unknown) => {
      // not kept: the next PDF tries again
      engine = undefined
      throw error
    }))
  const documents = new PdfDocuments({
    readFile: (path) => ctx.fs.read(path),
    openDocument: async (bytes) => (await load()).openPdf(bytes),
    reportError: (error) => ctx.logger('whiteboard').warn(error),
  })
  const open = new Set<string>()
  ctx.on('fs/changed', (changes) => {
    for (const { path, oldPath } of changes)
      for (const pdf of open) {
        if (!isWithin(pdf, path) && !(oldPath !== undefined && isWithin(pdf, oldPath))) continue
        open.delete(pdf)
        documents.invalidate(pdf)
      }
  })
  ctx.effect(
    () => () => {
      void documents.closeAll().then(async () => (await engine)?.releaseRenderDocument())
    },
    'whiteboard.pdf',
  )
  return {
    open: (path) => {
      open.add(path)
      return documents.open(path)
    },
    addAnnotations: async (pdf, annotations) => {
      const bytes = await (await load()).addAnnotationsToPdf(new Uint8Array(pdf), annotations)
      return bytes.slice().buffer
    },
  }
}
