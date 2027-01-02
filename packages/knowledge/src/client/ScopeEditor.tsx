import { useMemo, useState } from 'react'
import { Button, cx, Dialog, Icon, TextField } from '@topos/ui'
import {
  applyRule,
  buildFolderFileCounts,
  describeScope,
  effectiveState,
  estimateFiles,
  findRuleKind,
  includeScopeLabels,
  ruleDisabledReason,
  type ScopeRule,
  type ScopeRuleKind,
} from '../domain/scopeRules.ts'
import type { useKnowledge } from './service.ts'

type Translate = ReturnType<typeof useKnowledge>['t']

const folderName = (path: string) => path.split('/').pop() || '/'

/** "Only Work/, Projects/ and 2 more, excluding 1". */
export function scopeText(t: Translate, rules: readonly ScopeRule[]): string {
  const labels = includeScopeLabels(rules, () => 'folder')
  const excluded = describeScope(rules, () => 'folder').exclude.total
  const shown = labels.slice(0, 2).join('、')
  const items =
    labels.length === 0
      ? t('scopeWholeVault')
      : t('scopeOnly', { items: labels.length > 2 ? t('scopeMore', { items: shown, n: labels.length }) : shown })
  return excluded > 0 ? t('scopeExcluding', { items, n: excluded }) : items
}

interface Node {
  path: string
  children: Node[]
}

function folderTree(folders: readonly string[]): Node[] {
  const nodes = new Map<string, Node>([['', { path: '', children: [] }]])
  const ensure = (path: string): Node => {
    let node = nodes.get(path)
    if (!node) {
      nodes.set(path, (node = { path, children: [] }))
      const at = path.lastIndexOf('/')
      ensure(at < 0 ? '' : path.slice(0, at)).children.push(node)
    }
    return node
  }
  for (const folder of [...folders].sort()) ensure(folder)
  return nodes.get('')!.children
}

/** The folders that match, with the ones above them. */
function filterTree(nodes: Node[], keep: (node: Node) => boolean): Node[] {
  return nodes.flatMap((node) => {
    const children = filterTree(node.children, keep)
    return keep(node) || children.length > 0 ? [{ path: node.path, children }] : []
  })
}

export function ScopeEditor({
  t,
  folders,
  files,
  rules: initial,
  onSave,
  onClose,
}: {
  t: Translate
  folders: readonly string[]
  /** What could be indexed, for the count of what is. */
  files: readonly string[]
  rules: ScopeRule[]
  onSave(rules: ScopeRule[]): void
  onClose(): void
}) {
  const [rules, setRules] = useState(initial)
  const only = rules.some(({ kind }) => kind === 'include')
  const [flip, setFlip] = useState({ only, count: 0 })
  if (flip.only !== only) setFlip({ only, count: flip.count + 1 })
  const flips = flip.count
  const [query, setQuery] = useState('')
  const [onlyRules, setOnlyRules] = useState(false)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const tree = useMemo(() => folderTree(folders), [folders])
  const counts = useMemo(() => buildFolderFileCounts(files), [files])
  const lowered = query.trim().toLowerCase()
  const filtering = lowered !== '' || onlyRules
  const shown = filtering
    ? filterTree(tree, (node) => node.path.toLowerCase().includes(lowered) && (!onlyRules || findRuleKind(rules, node.path) !== null))
    : tree
  const estimate = estimateFiles(files, rules)

  const toggleOpen = (path: string) => {
    const next = new Set(open)
    if (!next.delete(path)) next.add(path)
    setOpen(next)
  }

  const mark = (path: string, kind: ScopeRuleKind) => setRules(applyRule(rules, path, findRuleKind(rules, path) === kind ? null : kind))

  const render = (nodes: Node[], depth: number) =>
    nodes.map((node) => {
      const isOpen = filtering || open.has(node.path)
      const own = findRuleKind(rules, node.path)
      return (
        <div key={node.path} role="treeitem" aria-expanded={node.children.length > 0 ? isOpen : undefined}>
          <div
            className="topos-knowledge-scope-row"
            data-state={effectiveState(node.path, rules).state}
            data-path={node.path}
            data-own={own ?? undefined}
            style={{ paddingInlineStart: depth * 16 }}
          >
            <button
              type="button"
              className="topos-knowledge-scope-folder"
              aria-label={node.path}
              onClick={() => toggleOpen(node.path)}
              disabled={node.children.length === 0}
            >
              <span className={cx('topos-knowledge-scope-arrow', node.children.length === 0 && 'topos-knowledge-scope-blank')}>
                <Icon icon={isOpen ? 'chevronDown' : 'chevronRight'} size={12} />
              </span>
              <Icon icon="folder" size={14} />
              <span className="topos-knowledge-scope-name">{folderName(node.path)}</span>
              <span className="topos-knowledge-scope-count">{counts.get(node.path) ?? 0}</span>
            </button>
            {(['include', 'exclude'] as const).map((kind) => {
              const reason = ruleDisabledReason(node.path, kind, rules)
              return (
                <button
                  key={kind}
                  type="button"
                  className="topos-knowledge-mark"
                  data-kind={kind}
                  aria-pressed={own === kind}
                  disabled={reason !== null}
                  title={reason ? t(`editor.${reason.kind}`, { name: folderName(reason.ancestor) }) : undefined}
                  onClick={() => mark(node.path, kind)}
                >
                  {t(`editor.${kind}`)}
                </button>
              )
            })}
          </div>
          {isOpen && node.children.length > 0 && <div role="group">{render(node.children, depth + 1)}</div>}
        </div>
      )
    })

  return (
    <Dialog
      title={t('editor.title')}
      width="wide"
      onClose={onClose}
      actions={
        <>
          <span className="topos-knowledge-scope-estimate">{t('editor.estimate', estimate)}</span>
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" onClick={() => onSave(rules)}>
            {t('save')}
          </Button>
        </>
      }
    >
      <p className="topos-setting-description">{t('editor.subtitle')}</p>
      {/* between the whole vault and only parts of it, it is made anew to be noticed */}
      <p key={flips} className="topos-knowledge-scope-status" data-flipped={flips > 0 || undefined}>
        {scopeText(t, rules)}
        {rules.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setRules([])}>
            {t('editor.reset')}
          </Button>
        )}
      </p>
      <div className="topos-knowledge-scope-tools">
        <TextField label={t('editor.search')} showLabel={false} placeholder={t('editor.search')} value={query} onChange={setQuery} />
        <Button size="sm" aria-pressed={onlyRules} onClick={() => setOnlyRules(!onlyRules)}>
          {t('editor.onlyRules')}
        </Button>
      </div>
      <div className="topos-knowledge-scope-tree" role="tree">
        {shown.length > 0 ? (
          render(shown, 0)
        ) : (
          <p className="topos-setting-description">{t(onlyRules && !lowered ? 'editor.noRules' : 'editor.noMatch')}</p>
        )}
      </div>
    </Dialog>
  )
}
