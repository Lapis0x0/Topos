import type { Context } from '@topos/cordis'
import { normalizeVaultPath, type AgentToolResult } from '@topos/core/host'
import { applyBoardEdit, type BoardEdit, type BoardEditResult } from '../domain/edit.ts'
import { emptyBoard, parseBoard, serializeBoard, type Board } from '../domain/fileFormat.ts'
import { mintEdgeId, mintNodeId } from '../domain/ids.ts'
import { noteBody } from '../domain/noteBody.ts'
import { previewablePaths, readBoardCard, summarizeBoard } from '../domain/summary.ts'
import { GRID_WORLD_STEP_PX, NEW_CARD_SIZE, NEW_EMBED_CARD_SIZE, fileCardSizes } from '../ui/constants.ts'
import { boardToolSchemas } from './board-tool-schemas.ts'

const EXTENSION = '.yoloboard'

/** How much of a note is read for its card's preview: a note whose first kilobyte is all frontmatter should still show a sentence. */
const PREVIEW_SOURCE_CHARS = 2000

const decoder = new TextDecoder()
const encoder = new TextEncoder()

/**
 * What an agent does with a whiteboard. Reading answers with a summary
 * instead of the file's JSON; writing works on cards and connections, never
 * on text. An open board follows the file, as it does when any other program
 * changes it.
 */
export function boardAgentTools(ctx: Context) {
  const { agentTools } = ctx
  agentTools.register({
    name: 'read_board',
    title: { en: 'Read whiteboard', zh: '查看白板' },
    description: boardToolSchemas.readDescription,
    input: boardToolSchemas.read,
    kind: 'read',
    run: (input) => readBoard(ctx, input),
  })
  agentTools.register({
    name: 'edit_board',
    title: { en: 'Edit whiteboard', zh: '修改白板' },
    description: boardToolSchemas.editDescription,
    input: boardToolSchemas.edit,
    kind: 'edit',
    run: (input) => editBoard(ctx, input),
  })
  agentTools.register({
    name: 'create_board',
    title: { en: 'Create whiteboard', zh: '新建白板' },
    description: boardToolSchemas.createDescription,
    input: boardToolSchemas.create,
    kind: 'create',
    run: (input) => createBoard(ctx, input),
  })
}
boardAgentTools.inject = ['agentTools', 'fs']

const failed = (text: string): AgentToolResult => ({ text, isError: true })

/** The board's path, or what is wrong with the one given. */
function boardPath(input: Record<string, unknown>): { path: string } | { error: AgentToolResult } {
  const given = input.path
  if (typeof given !== 'string' || given.trim() === '') return { error: failed('"path" is required.') }
  if (!given.toLowerCase().endsWith(EXTENSION)) return { error: failed(`"${given}" is not a whiteboard (${EXTENSION}).`) }
  try {
    return { path: normalizeVaultPath(given) }
  } catch {
    return { error: failed(`"${given}" is not a path in the vault.`) }
  }
}

const readText = async ({ fs }: Context, path: string) => decoder.decode(await fs.read(path))

/** The board at `path`, with the text it was read from. */
async function openBoard(ctx: Context, path: string): Promise<{ text: string; board: Board } | { error: AgentToolResult }> {
  if ((await ctx.fs.stat(path))?.kind !== 'file') return { error: failed(`There is no whiteboard at "${path}".`) }
  const text = await readText(ctx, path)
  const parsed = parseBoard(text)
  return parsed.ok ? { text, board: parsed.board } : { error: failed(`"${path}" could not be read as a whiteboard.`) }
}

async function readBoard(ctx: Context, input: Record<string, unknown>): Promise<AgentToolResult> {
  const target = boardPath(input)
  if ('error' in target) return target.error
  const opened = await openBoard(ctx, target.path)
  if ('error' in opened) return opened.error
  if (typeof input.card === 'string' && input.card) {
    const card = readBoardCard(opened.board, input.card)
    return card === null ? failed(`No card with id "${input.card}" on this board.`) : { text: card }
  }
  return { text: summarizeBoard(opened.board, { path: target.path, previews: await notePreviews(ctx, opened.board) }) }
}

/** The leading text of every note a card shows. A card whose file is gone has none, and the summary says which file it points at. */
async function notePreviews(ctx: Context, board: Board): Promise<Map<string, string>> {
  const previews = new Map<string, string>()
  await Promise.all(
    previewablePaths(board).map(async (path) => {
      const text = await readText(ctx, path).catch(() => null)
      if (text !== null) previews.set(path, noteBody(text).slice(0, PREVIEW_SOURCE_CHARS))
    }),
  )
  return previews
}

async function editBoard(ctx: Context, input: Record<string, unknown>): Promise<AgentToolResult> {
  const target = boardPath(input)
  if ('error' in target) return target.error
  const { path } = target
  const edit = input as BoardEdit
  const files = (Array.isArray(edit.create) ? edit.create : []).map((op) => (typeof op?.file === 'string' ? op.file.trim() : ''))
  // a card for a file that is not there would be a broken card reported as a success
  for (const [index, file] of files.entries()) {
    if (file && (await ctx.fs.stat(file).catch(() => null))?.kind !== 'file') {
      return failed(`create[${index}].file: there is no file at "${file}" in the vault.`)
    }
  }
  const sizes = await fileCardSizes(cardFiles(ctx), files.filter(Boolean))
  const opened = await openBoard(ctx, path)
  if ('error' in opened) return opened.error
  const outcome = applyBoardEdit(opened.board, edit, {
    newNodeId: mintNodeId,
    newEdgeId: mintEdgeId,
    gridStep: GRID_WORLD_STEP_PX,
    textCardSize: NEW_CARD_SIZE,
    fileCardSize: (file) => sizes.get(file) ?? NEW_EMBED_CARD_SIZE,
    embedCardSize: NEW_EMBED_CARD_SIZE,
  })
  if (!outcome.ok) return failed(outcome.error)
  if (outcome.board === opened.board) return { text: `${path}: nothing to change.` }
  // no retry: done again on a board the model has not seen, the edit may land where nobody meant it to
  if ((await readText(ctx, path)) !== opened.text) {
    return failed(`"${path}" changed while this edit was being prepared. Read it again and retry.`)
  }
  const after = serializeBoard(outcome.board)
  await ctx.fs.write(path, encoder.encode(after))
  return { text: describeEdit(path, outcome), edits: [{ path, before: opened.text, after }] }
}

function describeEdit(path: string, outcome: Extract<BoardEditResult, { ok: true }>): string {
  const made = [
    ['cards', outcome.createdCardIds],
    ['connections', outcome.createdEdgeIds],
    ['groups', outcome.createdGroupIds],
  ] as const
  return [`Edited ${path}.`, ...made.flatMap(([name, ids]) => (ids.length > 0 ? [`new ${name}: ${ids.join(' ')}`] : []))].join('\n')
}

async function createBoard(ctx: Context, input: Record<string, unknown>): Promise<AgentToolResult> {
  const target = boardPath(input)
  if ('error' in target) return target.error
  const { path } = target
  if (await ctx.fs.stat(path)) return failed(`"${path}" already exists.`)
  const after = serializeBoard(emptyBoard())
  await ctx.fs.write(path, encoder.encode(after))
  return { text: `Created ${path}. It is empty; add cards with edit_board.`, edits: [{ path, before: null, after }] }
}

/** What the size of a card that shows a file depends on: the text of a board, the first page of a PDF. */
function cardFiles(ctx: Context): Parameters<typeof fileCardSizes>[0] {
  return {
    vault: { readText: (path: string) => readText(ctx, path) },
    pdf: {
      async open(path: string) {
        const { PDFDocument } = await import('pdf-lib')
        const document = await PDFDocument.load(await ctx.fs.read(path), { updateMetadata: false, ignoreEncryption: true })
        return {
          getPage: async (number: number) => {
            const page = document.getPage(number - 1)
            const { width, height } = page.getSize()
            return page.getRotation().angle % 180 === 0 ? { width, height } : { width: height, height: width }
          },
          release: () => undefined,
        }
      },
    },
  } as unknown as Parameters<typeof fileCardSizes>[0]
}
