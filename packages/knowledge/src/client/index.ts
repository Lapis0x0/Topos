import { lazy } from 'react'
import type { Context } from '@topos/cordis'
import { parseAddress, showSettings, toposAddress, type Descriptor } from '@topos/core/client'
import { knowledgeMessages } from './messages.ts'
import { Knowledge } from './service.ts'
import { knowledgeItems } from './settings-items.ts'
import { SETTINGS_SECTION, SimilarView } from './SimilarView.tsx'

const KnowledgeSettings = lazy(async () => ({ default: (await import('./KnowledgeSettings.tsx')).KnowledgeSettings }))

export { Knowledge } from './service.ts'

const SIMILAR = 'similar'
const address = () => toposAddress(SIMILAR)

const isSimilar = (candidate: string) => {
  const target = parseAddress(candidate)
  return target.scheme === 'topos' && target.type === SIMILAR
}

/** Bring similar notes into sight: where they are already, else in the right dock. */
export function openSimilar({ workspace }: Context): void {
  const open = workspace.findTab(isSimilar)
  if (open) return workspace.showTab(open.id)
  workspace.move(workspace.open(address(), { newTab: true }), { kind: 'edge', edge: 'right' })
}

/** The similar notes view, the settings page and the way to them. */
export function knowledgeViews(ctx: Context) {
  const t = (key: string) => ctx.i18n.t(`knowledge.${key}`)
  ctx.addresses.register({
    id: 'knowledge.similar',
    scheme: { type: SIMILAR },
    subject: [{ file: ['md', 'pdf'] }],
    describe: (_, emit) => {
      const update = () => emit({ icon: 'link', title: t('similar.title') } satisfies Descriptor)
      update()
      return ctx.i18n.version.subscribe(update)
    },
  })
  ctx.views.register({
    id: 'knowledge.similar',
    title: () => t('similar.title'),
    patterns: [{ topos: SIMILAR }],
    scale: 'page',
    component: SimilarView,
  })
  // a tab of the AI's settings page
  ctx.settings.register({
    id: SETTINGS_SECTION,
    title: (own) => (own ? own('knowledge.title') : t('title')),
    component: KnowledgeSettings,
    items: knowledgeItems,
    order: 30,
  })
  ctx.actions.register({
    id: 'knowledge.similar',
    title: () => t('similar.open'),
    icon: 'link',
    group: 'open',
    opens: address(),
    run: () => openSimilar(ctx),
  })
  ctx.actions.register({
    id: 'knowledge.settings',
    title: () => t('similar.manage'),
    icon: 'settings',
    group: 'open',
    run: () => showSettings(ctx, SETTINGS_SECTION),
  })
}
knowledgeViews.inject = ['actions', 'addresses', 'i18n', 'knowledge', 'settings', 'views', 'workspace', 'vault', 'plugins', 'notifications']

/** The knowledge package's client side: the `ctx.knowledge` service, similar notes and the settings. */
export function knowledgeClient(ctx: Context) {
  ctx.inject(['i18n'], (inner) => void inner.i18n.define(knowledgeMessages))
  ctx.use(Knowledge)
  ctx.use(knowledgeViews)
}
