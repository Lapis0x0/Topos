import { useState } from 'react'
import type { Context } from '@topos/cordis'
import { Decoration, Icon, Menu, type RowDecoration } from '@topos/ui'
import { parseAddress } from '../../shared/index.ts'
import { useDescriptor, useMarks } from '../framework/AddressViews.tsx'
import { useSelector, useT } from '../ui/hooks.ts'
import { useBacklinks } from '../views/BacklinksView.tsx'
import type { PageModes } from '../workspace.ts'
import { currentAddress } from './tree.ts'

/** At most this many marks from one provider; the status bar is a summary, not a list. */
const PER_PROVIDER = 2

/** The first `PER_PROVIDER` marks of each provider (mark ids are `<provider>:<index>`). */
const fewPerProvider = (marks: readonly RowDecoration[]) =>
  marks.filter((mark) => Number(mark.id.slice(mark.id.lastIndexOf(':') + 1)) < PER_PROVIDER)

/**
 * The window's bottom right corner, over the page or the dock there; not there with nothing to say. It has no seats for plugins: it shows how
 * many notes link to the current one, the mode its page is in, the current
 * tab's meta line (a note's word count), the marks plugins put on the
 * current address (Git state, sync state of the note), and the marks on the
 * vault root `/`, which is where vault-wide state goes (the branch, offline).
 */
export function StatusBar({ ctx }: { ctx: Context }) {
  const current = useSelector(ctx.workspace.layout, currentAddress)
  const state = useDescriptor(ctx, current, true)
  const meta = state.status === 'ready' ? state.descriptor.meta : undefined
  const own = fewPerProvider(useMarks(ctx, current))
  const vault = fewPerProvider(useMarks(ctx, '/'))
  const file = fileOf(current)
  const tab = useSelector(ctx.workspace.layout, (layout) => layout.current ?? undefined)
  const modes = useSelector(ctx.workspace.modes, (all) => (tab === undefined ? undefined : all.get(tab)))
  if (!meta && file === undefined && !modes?.offer && own.length === 0 && vault.length === 0) return null
  return (
    <footer className="topos-statusbar" data-flip="statusbar" data-flip-by="end" data-flip-from="none">
      {file !== undefined && <BacklinkCount ctx={ctx} path={file} />}
      {tab !== undefined && modes?.offer && <ModeChoice ctx={ctx} tab={tab} offer={modes.offer} current={modes.current} />}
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

/** The path of the note an address shows. */
function fileOf(address: string | undefined): string | undefined {
  if (address === undefined) return undefined
  try {
    const target = parseAddress(address)
    return target.scheme === 'path' && !target.folder && target.path.endsWith('.md') ? target.path : undefined
  } catch {
    // not an address
    return undefined
  }
}

/** How many notes link to the current one; pressing it shows them. */
function BacklinkCount({ ctx, path }: { ctx: Context; path: string }) {
  const t = useT(ctx)
  const list = useBacklinks(ctx, path)
  if (!list) return null
  return (
    <button type="button" className="topos-statusbar-button" data-item="backlinks" onClick={() => ctx.workspace.show('topos:note')}>
      {t('core.status.backlinks', { count: list.length })}
    </button>
  )
}

/** How the current page is shown; pressing it offers the other ways. */
function ModeChoice({ ctx, tab, offer, current }: { ctx: Context; tab: string; offer: PageModes; current: string }) {
  const t = useT(ctx)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const mode = offer.choices.find((choice) => choice.id === current)
  if (!mode) return null
  const label = t('core.status.mode', { mode: mode.label })
  return (
    <>
      <button
        type="button"
        className="topos-statusbar-button"
        data-item="mode"
        aria-label={label}
        title={label}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          // above the bar: a menu is its entries of 30 px and 5 px around them
          setAt({ x: box.left, y: box.top - offer.choices.length * 30 - 18 })
        }}
      >
        <Icon icon={mode.icon} size={14} />
      </button>
      {at && (
        <Menu
          label={label}
          at={at}
          onClose={() => setAt(null)}
          entries={offer.choices.map((choice) => ({
            id: choice.id,
            label: choice.label,
            icon: choice.id === current ? 'check' : choice.icon,
            run: () => ctx.workspace.setMode(tab, choice.id),
          }))}
        />
      )}
    </>
  )
}
