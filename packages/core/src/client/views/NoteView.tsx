import type { CSSProperties } from 'react'
import { Section } from '@topos/ui'
import type { PageViewProps } from '../framework/views.ts'
import { PageStatus } from '../layout/PageShell.tsx'
import { useT } from '../ui/hooks.ts'
import { BacklinksList, countLinks, useBacklinks } from './BacklinksView.tsx'
import { OutlineList, useOutline } from './OutlineView.tsx'

/**
 * `topos:note?of=<file>`: what there is to know about one file, on one page:
 * its outline, when it has headings, and what links to it. The two lists are
 * also views of their own (`topos:outline`, `topos:backlinks`).
 */
export function NoteView({ ctx, target }: PageViewProps) {
  const t = useT(ctx)
  const path = target.scheme === 'topos' ? target.params.of : undefined
  const headings = useOutline(ctx, path)
  const backlinks = useBacklinks(ctx, path)
  if (path === undefined) return <PageStatus status="empty" title={t('core.backlinks.noFile')} />
  if (headings === undefined || backlinks === undefined) return <PageStatus status="loading" />
  return (
    <div className="topos-note-info">
      {headings.length > 0 && (
        // it gives way to the backlinks when both are long, but not below nearly half the page
        <div className="topos-note-info-part" data-part="outline" style={{ '--topos-outline-rows': headings.length } as CSSProperties}>
          <Section title={t('core.outline.title')}>
            <OutlineList key={path} ctx={ctx} path={path} headings={headings} />
          </Section>
        </div>
      )}
      <div className="topos-note-info-part">
        <Section title={t('core.backlinks.title')} count={countLinks(backlinks)}>
          {backlinks.length > 0 ? (
            <BacklinksList ctx={ctx} list={backlinks} />
          ) : (
            <p className="topos-note-info-none">{t('core.backlinks.none')}</p>
          )}
        </Section>
      </div>
    </div>
  )
}
