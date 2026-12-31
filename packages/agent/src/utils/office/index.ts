import { parseDocx } from './docx.ts'
import { parsePptx } from './pptx.ts'
import type { OfficeDocumentKind, ParsedOfficeDocument } from './types.ts'
import { parseXlsx } from './xlsx.ts'

export type { OfficeDocumentKind, OfficeDocumentMetadata, ParsedOfficeDocument } from './types.ts'

export async function parseOfficeDocument(data: ArrayBuffer | Uint8Array, ext: OfficeDocumentKind): Promise<ParsedOfficeDocument> {
  switch (ext) {
    case 'docx':
      return parseDocx(data)
    case 'pptx':
      return parsePptx(data)
    case 'xlsx':
      return parseXlsx(data)
  }
}
