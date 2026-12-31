// A board changed in two places at once, as the files of both: what a page or
// a portal has not written yet, and what another program — or the host, for a
// renamed note — wrote meanwhile. In the file's shape, where every card is a
// node of its own, whatever group it is folded into.

import { type Board, parseBoard, serializeBoard } from './fileFormat.ts'
import { type FileChanges, applyChanges, changesBetween } from './portals.ts'

/**
 * `mine`, a board made from `base`, put on `theirs`, what something else made
 * of `base` meanwhile. Where both changed one card,
 * what each changed of it is kept, and mine stands for what both did. A file that
 * is not a board now (caught half written) is written over with mine.
 */
export function mergeBoards(base: string, mine: string, theirs: string): string {
  const [from, to, onto] = [base, mine, theirs].map((text) => parseBoard(text))
  if (!from?.ok || !to?.ok || !onto?.ok || theirs.trim() === '') return mine
  const changes = boardChanges(from.board, to.board)
  const board = changes ? applyChanges(onto.board, changes) : onto.board
  return serializeBoard({ ...board, camera: to.board.camera })
}

/** What going from one board of a file to another changes; null when nothing. */
export function boardChanges(before: Board, after: Board): FileChanges | null {
  return changesBetween({ board: before, portals: new Map() }, sameWhereEqual(before, after), '').get('') ?? null
}

/** `next` with every node and edge that is as it was in `before` being the same object: changes are told by identity. */
export function sameWhereEqual(before: Board, next: Board): Board {
  const keep = <T extends { id: string }>(was: readonly T[], is: readonly T[]): T[] => {
    const known = new Map(was.map((item) => [item.id, item]))
    return is.map((item) => {
      const old = known.get(item.id)
      return old && JSON.stringify(old) === JSON.stringify(item) ? old : item
    })
  }
  return { ...next, nodes: keep(before.nodes, next.nodes), edges: keep(before.edges, next.edges) }
}
