import type { Context } from '@topos/cordis'
import { Decoration, type RowDecoration } from '@topos/ui'
import { useDescriptor, useMarks } from '../framework/AddressViews.tsx'
import { useSelector } from '../ui/hooks.ts'
import { currentAddress } from './tree.ts'

/** At most this many marks from one provider; the status bar is a summary, not a list. */
const PER_PROVIDER = 2

/** The first `PER_PROVIDER` marks of each provider (mark ids are `<provider>:<index>`). */
const fewPerProvider = (marks: readonly RowDecoration[]) =>
  marks.filter((mark) => Number(mark.id.slice(mark.id.lastIndexOf(':') + 1)) < PER_PROVIDER)

/**
 * The window's bottom right corner, over the page or the dock there; not there with nothing to say. It has no seats for plugins: it shows the
 * current tab's meta line (a note's word count), the marks plugins put on the
 * current address (Git state, sync state of the note), and the marks on the
 * vault root `/`, which is where vault-wide state goes (the branch, offline).
 */
export function StatusBar({ ctx }: { ctx: Context }) {
  const current = useSelector(ctx.workspace.layout, currentAddress)
  const state = useDescriptor(ctx, current, true)
  const meta = state.status === 'ready' ? state.descriptor.meta : undefined
  const own = fewPerProvider(useMarks(ctx, current))
  const vault = fewPerProvider(useMarks(ctx, '/'))
  if (!meta && own.length === 0 && vault.length === 0) return null
  return (
    <footer className="topos-statusbar" data-flip="statusbar" data-flip-by="end" data-flip-from="none">
      {own.map((mark) => (
        <Decoration key={`own:${mark.id}`} decoration={mark} />
      ))}
      {meta && <span className="topos-statusbar-meta">{meta}</span>}
      {vault.map((mark) => (
        <Decoration key={`vault:${mark.id}`} decoration={mark} />
      ))}
    </footer>
  )
}
