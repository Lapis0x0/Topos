import { createHash } from 'node:crypto'
import { MARKDOWN_SEPARATORS, RecursiveCharacterTextSplitter } from '../domain/textSplitter.ts'
import type { DesiredChunk } from '../domain/reconciler.ts'
import { extractPdfPages } from './pdf.ts'

const PDF_PAGE_CHUNK_CHARS = 1500

/** First 16 hex characters of SHA-256: enough to tell chunks apart. */
export const contentHash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)

export function chunkMarkdown(text: string, chunkSize: number): DesiredChunk[] {
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize,
    chunkOverlap: Math.min(200, Math.floor(chunkSize / 2)),
    separators: MARKDOWN_SEPARATORS,
  })
  return splitter.splitWithLines(text.split('\u0000').join('')).map(({ content, lines }) => ({
    content,
    contentHash: contentHash(content),
    startLine: lines.from,
    endLine: lines.to,
  }))
}

/** A PDF is chunked by page; a long page is split further. */
export async function chunkPdf(data: Uint8Array, chunkSize: number, signal?: AbortSignal): Promise<DesiredChunk[]> {
  const splitter = new RecursiveCharacterTextSplitter({ chunkSize: Math.min(PDF_PAGE_CHUNK_CHARS, chunkSize), chunkOverlap: 0 })
  const chunks: DesiredChunk[] = []
  const add = (page: number, content: string, startLine: number, endLine: number) => {
    const text = `[page ${page}]\n${content}`
    chunks.push({ content: text, contentHash: contentHash(text), page, startLine, endLine })
  }
  for (const { page, text } of await extractPdfPages(data, signal)) {
    const trimmed = text.split('\u0000').join('').trim()
    if (!trimmed) continue
    if (trimmed.length <= PDF_PAGE_CHUNK_CHARS) add(page, trimmed, 1, trimmed.split('\n').length)
    else for (const { content, lines } of splitter.splitWithLines(trimmed)) add(page, content, lines.from, lines.to)
  }
  return chunks
}
