import { diff } from '@codemirror/merge'
import { ChangeSet, Text } from '@codemirror/state'

/** What was done to `base` to make `next` of it. */
const changesTo = (base: string, next: string): ChangeSet =>
  ChangeSet.of(
    diff(base, next).map(({ fromA, toA, fromB, toB }) => ({ from: fromA, to: toA, insert: Text.of(next.slice(fromB, toB).split('\n')) })),
    base.length,
  )

/** A text changed in two places at once: `mine` and `theirs`, both made from `base`, in one. Where they touch, both are there. */
export function mergeText(base: string, mine: string, theirs: string): string {
  if (mine === base) return theirs
  if (theirs === base) return mine
  const ours = changesTo(base, mine)
  return ours
    .compose(changesTo(base, theirs).map(ours))
    .apply(Text.of(base.split('\n')))
    .toString()
}
