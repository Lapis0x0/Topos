// What a card's context needs from the vault: the texts that
// `domain/cardContext.ts`, which reads nothing itself, puts together.

import {
  type CardContextNoteTexts,
  cardSourceNotePaths,
  cardSourcePdfPages,
  nearbyNotePaths,
  pdfPageTextKey,
} from '../domain/cardContext.ts'
import type { Board, NodeId } from '../domain/fileFormat.ts'
import { noteBody } from '../domain/noteBody.ts'
import { CARD_PREVIEW_CHARS, previewablePaths } from '../domain/summary.ts'
import type { BoardHost, PdfDocument } from '../platform/types.ts'

/** Of a note only its first words are shown: a multiple of them, for the spaces that are folded. */
const PREVIEW_SOURCE_CHARS = CARD_PREVIEW_CHARS * 8

/** The beginning of every note on the board, and the whole of those this card is about. */
export async function resolveCardContextNotes(host: BoardHost, board: Board, nodeId: NodeId): Promise<CardContextNoteTexts> {
  const texts = new Map<string, string>()
  const whole = new Set([...cardSourceNotePaths(board, nodeId), ...nearbyNotePaths(board, nodeId)])
  await Promise.all([
    ...previewablePaths(board).map(async (path) => {
      // a note that is gone has no text, and the context says so
      const text = await host.vault.readText(path).catch(() => null)
      if (text !== null) texts.set(path, whole.has(path) ? noteBody(text) : noteBody(text).slice(0, PREVIEW_SOURCE_CHARS))
    }),
    ...cardSourcePdfPages(board, nodeId).map(async ({ file, page }) => {
      const text = await pdfPageText(host, file, page)
      if (text !== null) texts.set(pdfPageTextKey(file, page), text)
    }),
  ])
  return texts
}

async function pdfPageText(host: BoardHost, file: string, page: number): Promise<string | null> {
  let pdf: PdfDocument | undefined
  try {
    pdf = await host.pdf.open(file)
    if (page > pdf.pageCount) return null
    const items = await (await pdf.getPage(page)).getTextItems()
    return items
      .map(({ text, endsLine }) => (endsLine ? `${text}\n` : text))
      .join('')
      .trim()
  } catch {
    return null
  } finally {
    pdf?.release()
  }
}
