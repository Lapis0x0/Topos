import { describe, expect, it } from 'vitest'
import { chunkPdf } from './chunking.ts'

/** The smallest PDF with a line of text on each of its pages; pdf.js rebuilds the missing cross-reference table. */
function pdf(...lines: string[]): Uint8Array {
  const pages = lines.map((_, i) => `${4 + i * 2} 0 R`).join(' ')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages}] /Count ${lines.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...lines.flatMap((line, i) => {
      const stream = `BT /F1 12 Tf 50 700 Td (${line}) Tj ET`
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      ]
    }),
  ]
  const body = objects.map((object, i) => `${i + 1} 0 obj\n${object}\nendobj\n`).join('')
  return new TextEncoder().encode(`%PDF-1.4\n${body}trailer\n<< /Root 1 0 R >>\n%%EOF`)
}

describe('chunkPdf', () => {
  it('chunks the text of a PDF by page', async () => {
    const chunks = await chunkPdf(pdf('Orchard apples', 'About taxes'), 1000)
    expect(chunks.map(({ content, page }) => [page, content])).toEqual([
      [1, '[page 1]\nOrchard apples'],
      [2, '[page 2]\nAbout taxes'],
    ])
  })
})
