import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { PageStatus, settingsAddress, type PageViewProps } from '@topos/core/client'
import { summarizeNote } from '@topos/markdown/client'
import { Button, IconButton, Menu, type MenuEntry } from '@topos/ui'
import type { SimilarNote } from '../domain/similarNotes.ts'
import type { KnowledgeBase } from '../domain/types.ts'
import { linkTo } from './link.ts'
import { noteName } from './format.ts'
import { useKnowledge, useService, type Knowledge } from './service.ts'

export const SETTINGS_SECTION = 'ai/knowledge'

/** How long a query may run before the panel says it is loading: under this it would only flicker. */
const LOADING_DELAY_MS = 160
/** How many strength ticks a passage shows. */
const TICKS = 3

type State =
  | { status: 'loading' }
  | { status: 'no-model' }
  | { status: 'ready'; path: string; notes: SimilarNote[] }
  | { status: 'source-not-indexed'; path: string; indexableKbIds: string[] }
  | { status: 'error'; message: string }

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Runs of blank lines collapse to one, so that a passage is not a wall with gaps. */
const condense = (content: string) => content.trim().replace(/\n\s*\n\s*/g, '\n')
/** What a folded card says: prose, unless the passage has none. */
const previewOf = (content: string) => summarizeNote(content).preview || condense(content)

/** The notes similar to the one the address names, which the framework fills in with the current note. */
export function SimilarView({ ctx, target, active }: PageViewProps) {
  const knowledge = useService(ctx)!
  const { t, settings, state } = useKnowledge(knowledge)
  const path = target.scheme === 'topos' ? target.params.of : undefined
  const [result, setResult] = useState<State>({ status: 'loading' })
  const [refresh, setRefresh] = useState(0)
  const [indexing, setIndexing] = useState(false)
  const [count, setCount] = useState<number | null>(null)
  const generation = useRef(0)
  const scope = settings.similarNotesKnowledgeBaseIds
  const scopeKey = scope?.join('\n') ?? ''
  const model = settings.embedding ? `${settings.embedding.provider}/${settings.embedding.model}` : ''
  const bases = settings.knowledgeBases.map(({ id }) => id).join('\n')
  const version = state?.indexVersion

  useEffect(() => {
    if (!active || path === undefined) return
    const run = ++generation.current
    const loading = setTimeout(() => run === generation.current && setResult({ status: 'loading' }), LOADING_DELAY_MS)
    const settle = (next: State) => {
      clearTimeout(loading)
      if (run === generation.current) setResult(next)
    }
    const ids = scopeKey ? scopeKey.split('\n') : undefined
    knowledge.api.similar(path, ids).then(
      (outcome) => {
        if (outcome.kind === 'no-embedding-model') settle({ status: 'no-model' })
        else if (outcome.kind === 'ready') settle({ status: 'ready', path, notes: outcome.notes })
        else settle({ status: 'source-not-indexed', path, indexableKbIds: outcome.indexableKbIds })
      },
      (error: unknown) => settle({ status: 'error', message: message(error) }),
    )
    void knowledge.api.indexedCount(ids).then((found) => run === generation.current && setCount(found))
    return () => clearTimeout(loading)
  }, [knowledge, path, scopeKey, model, bases, version, active, refresh])

  const openSettings = () => ctx.workspace.open(settingsAddress(SETTINGS_SECTION), { newTab: true })

  if (path === undefined) return <PageStatus status="empty" title={t('similar.noNote')} description={t('similar.noNoteHint')} />

  const indexNote = async (kbIds: string[]) => {
    setIndexing(true)
    try {
      await knowledge.api.indexFile(kbIds, path)
      setRefresh((n) => n + 1)
    } catch (error) {
      ctx.notifications.show({ message: `${t('similar.indexFailed')}: ${message(error)}`, tone: 'danger' })
    } finally {
      setIndexing(false)
    }
  }

  const body = () => {
    switch (result.status) {
      case 'loading':
        return <PageStatus status="loading" />
      case 'no-model':
        return (
          <div className="topos-knowledge-empty">
            <strong>{t('similar.noModel')}</strong>
            <p>{t('similar.noModelHint')}</p>
            <Button size="sm" onClick={openSettings}>
              {t('similar.configure')}
            </Button>
          </div>
        )
      case 'source-not-indexed': {
        const indexable = result.indexableKbIds.length > 0
        return (
          <div className="topos-knowledge-empty">
            <strong>{t(indexable ? 'similar.notIndexed' : 'similar.outOfScope')}</strong>
            <p>{t(indexable ? 'similar.notIndexedHint' : 'similar.outOfScopeHint')}</p>
            {indexable && (
              <Button size="sm" variant="primary" disabled={indexing} onClick={() => void indexNote(result.indexableKbIds)}>
                {t(indexing ? 'similar.indexing' : 'similar.index')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={openSettings}>
              {t('similar.manage')}
            </Button>
          </div>
        )
      }
      case 'error':
        return (
          <div className="topos-knowledge-empty">
            <strong>{t('similar.error')}</strong>
            <p>{result.message}</p>
            <Button size="sm" onClick={() => setRefresh((n) => n + 1)}>
              {t('similar.retry')}
            </Button>
          </div>
        )
      case 'ready':
        if (result.notes.length === 0) {
          return (
            <div className="topos-knowledge-empty">
              <strong>{t('similar.empty')}</strong>
              <p>{count === null ? t('similar.emptyHint') : t('similar.searched', { count })}</p>
            </div>
          )
        }
        return (
          <div className="topos-knowledge-similar-list" role="list">
            {result.notes.map((note) => (
              <SimilarCard key={note.path} knowledge={knowledge} note={note} source={result.path} />
            ))}
          </div>
        )
    }
  }

  return (
    <div className="topos-knowledge-similar">
      <div className="topos-knowledge-similar-scope">
        <span>{t('similar.scope')}</span>
        <ScopeSelect knowledge={knowledge} bases={settings.knowledgeBases} selected={scope} onManage={openSettings} />
      </div>
      {result.status === 'ready' && (
        <div className="topos-knowledge-similar-source">{t('similar.basedOn', { name: noteName(result.path) })}</div>
      )}
      {body()}
    </div>
  )
}

/** Which knowledge bases are searched. All is a choice of its own: a base added later joins it. */
function ScopeSelect({
  knowledge,
  bases,
  selected,
  onManage,
}: {
  knowledge: Knowledge
  bases: KnowledgeBase[]
  selected: string[] | undefined
  onManage(): void
}) {
  const { t } = useKnowledge(knowledge)
  const [at, setAt] = useState<Element | null>(null)
  const chosen = bases.filter(({ id }) => selected?.includes(id))
  const label = chosen.length === 0 ? t('similar.all') : chosen.length === 1 ? chosen[0]!.name : t('similar.some', { count: chosen.length })
  const set = (ids: string[]) => void knowledge.update({ similarNotesKnowledgeBaseIds: ids.length > 0 ? ids : [] })
  const entries: MenuEntry[] = [
    { id: 'all', label: t('similar.all'), checked: chosen.length === 0, run: () => set([]) },
    ...bases.map((base): MenuEntry => {
      const on = chosen.includes(base)
      return {
        id: base.id,
        label: base.name,
        checked: on,
        run: () => set(bases.filter((other) => (other === base ? !on : chosen.includes(other))).map(({ id }) => id)),
      }
    }),
    { kind: 'separator' },
    { id: 'manage', label: t('similar.manage'), run: onManage },
  ]
  return (
    <>
      <Button size="sm" variant="ghost" aria-haspopup="menu" onClick={(event: MouseEvent<HTMLButtonElement>) => setAt(event.currentTarget)}>
        {label}
      </Button>
      {at && <Menu label={t('similar.scope')} entries={entries} at={at} onClose={() => setAt(null)} />}
    </>
  )
}

function SimilarCard({ knowledge, note, source }: { knowledge: Knowledge; note: SimilarNote; source: string }) {
  const { ctx, t } = useKnowledge(knowledge)
  const [expanded, setExpanded] = useState(false)
  const folder = note.path.split('/').slice(0, -1).join(' / ')

  // the panel is of the note in front: a result opens behind it, unless asked for
  const open = (event: MouseEvent) => {
    // the index can lag behind a delete or a rename
    if (!ctx.vault.entry(note.path)) return
    const front = ctx.workspace.current()
    ctx.workspace.open(note.path, { newTab: true })
    if (front && !event.metaKey && !event.ctrlKey) ctx.workspace.activate(front.id)
  }

  const insert = () => {
    const editor = ctx.get('markdown', false)?.activeEditor
    if (!editor?.dom.isConnected || editor.state.readOnly) {
      return void ctx.notifications.show({ message: t('similar.insertUnavailable') })
    }
    const link = linkTo(note.path, source, ctx.vault.files(), ctx.plugins.loaded.getSnapshot().has('wikilinks'))
    editor.dispatch(editor.state.replaceSelection(link), { userEvent: 'input' })
    editor.focus()
  }

  return (
    <div
      className="topos-knowledge-card"
      role="listitem"
      data-path={note.path}
      data-expanded={expanded || undefined}
      onClick={(event) => {
        // the buttons have their own actions, and selecting a passage must not fold it away
        if ((event.target as HTMLElement).closest('button') || !window.getSelection()?.isCollapsed) return
        setExpanded((value) => !value)
      }}
    >
      {/* absolute, not relative to the list: a weak set draws every bar faint */}
      <div className="topos-knowledge-card-strength" style={{ opacity: note.strength }} aria-hidden="true" />
      <div className="topos-knowledge-card-body">
        <div className="topos-knowledge-card-head">
          <button type="button" className="topos-knowledge-card-title" data-preview={note.path} title={note.path} onClick={open}>
            {noteName(note.path)}
          </button>
          <IconButton
            size="sm"
            icon="link"
            label={t('similar.insertLink')}
            onMouseDown={(event) => event.preventDefault()}
            onClick={insert}
          />
          <IconButton
            size="sm"
            icon={expanded ? 'chevronUp' : 'chevronDown'}
            label={t(expanded ? 'similar.collapse' : 'similar.expand')}
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          />
        </div>
        {folder && <div className="topos-knowledge-card-path">{folder}</div>}
        {expanded ? (
          note.snippets.map((snippet) => (
            <div key={`${snippet.page}-${snippet.startLine}`} className="topos-knowledge-snippet">
              <div className="topos-knowledge-ticks" aria-hidden="true">
                {Array.from({ length: TICKS }, (_, tick) => (
                  <span key={tick} data-filled={tick < Math.max(1, Math.round(snippet.strength * TICKS)) || undefined} />
                ))}
              </div>
              <div className="topos-knowledge-snippet-text">{condense(snippet.content)}</div>
            </div>
          ))
        ) : (
          <div className="topos-knowledge-card-preview">{previewOf(note.snippets[0]?.content ?? '')}</div>
        )}
      </div>
    </div>
  )
}
