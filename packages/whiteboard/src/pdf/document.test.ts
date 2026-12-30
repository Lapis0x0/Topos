import { PDFDocument } from 'pdf-lib'
import * as pdfjs from 'pdfjs-dist'
import { expect, it, vi } from 'vitest'
import { createPdfDocument } from './document.ts'

// the build that runs outside a browser
vi.mock('pdfjs-dist', () => import('pdfjs-dist/legacy/build/pdf.mjs'))

async function open(pages: number) {
  const pdf = await PDFDocument.create()
  for (let n = 0; n < pages; n++) pdf.addPage([100, 100 + n])
  return createPdfDocument(pdfjs.getDocument({ data: await pdf.save() }))
}

it('gives every page of a document while a shorter one is open', async () => {
  const long = await open(5)
  const short = await open(1)
  expect((await long.getPage(5)).height).toBe(104)
  await expect(short.getPage(2)).rejects.toThrow('outside 1-1')
  await Promise.all([long.destroy(), short.destroy()])
})
