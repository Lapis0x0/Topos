// What an agent changed on a board, against the board before it: which cards
// and edges to mark, and how to say it in a few words. What the person
// changes meanwhile goes into the board before, so that it is never marked or
// taken back.
//
// Pure.

import type { Board, EdgeId, NodeId } from './fileFormat.ts'
import { boardChanges } from './mergeBoards.ts'
import { type FileChanges, applyChanges } from './portals.ts'

/** The cards and edges to mark. */
export type BoardMarks = Readonly<{ nodes: ReadonlySet<NodeId>; edges: ReadonlySet<EdgeId> }>

export const NO_MARKS: BoardMarks = { nodes: new Set(), edges: new Set() }

/** How many cards and edges there are of each. */
export type BoardEditCounts = Readonly<Record<'added' | 'changed' | 'removed' | 'edgesAdded' | 'edgesChanged' | 'edgesRemoved', number>>

export type BoardEdits = Readonly<{ marks: BoardMarks; counts: BoardEditCounts }>

type Side = 'added' | 'changed' | 'removed'

const sideOf = ({ before, after }: Readonly<{ before: unknown; after: unknown }>): Side =>
  !before ? 'added' : after ? 'changed' : 'removed'

/** What differs between the board before the agent and the board now; null when nothing does. */
export function boardEdits(original: Board, now: Board): BoardEdits | null {
  const changes = boardChanges(original, now)
  if (!changes) return null
  const counts = { added: 0, changed: 0, removed: 0, edgesAdded: 0, edgesChanged: 0, edgesRemoved: 0 }
  const nodes = new Set<NodeId>()
  const edges = new Set<EdgeId>()
  for (const [id, change] of changes.nodes) {
    const side = sideOf(change)
    counts[side]++
    if (side !== 'removed') nodes.add(id)
  }
  for (const [id, change] of changes.edges) {
    const side = sideOf(change)
    counts[side === 'added' ? 'edgesAdded' : side === 'changed' ? 'edgesChanged' : 'edgesRemoved']++
    if (side !== 'removed') edges.add(id)
  }
  return { marks: { nodes, edges }, counts }
}

/** The board before the agent, with what the person did since to anything not marked. */
export function withPersonsEdit(original: Board, step: FileChanges, marks: BoardMarks): Board {
  const outside = <T>(changes: ReadonlyMap<string, T>, marked: ReadonlySet<string>) =>
    new Map([...changes].filter(([id]) => !marked.has(id)))
  return applyChanges(original, { nodes: outside(step.nodes, marks.nodes), edges: outside(step.edges, marks.edges) })
}
