import {
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Filter,
  Folder,
  FolderOpen,
  Globe,
  Search,
  Target,
} from '../../platform/icons.tsx'
import { type App, Platform } from '../../platform/app.ts'
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react'

import { useApp } from '../../contexts/app-context.tsx'
import { useLanguage } from '../../contexts/language-context.tsx'

import {
  type ScopePathKind,
  type ScopeRule,
  type ScopeRuleKind,
  applyRule,
  buildFolderFileCounts,
  effectiveState,
  estimateFiles,
  findRuleKind,
  hasIncludeRule,
  isSameRules,
  normalizeScopePath,
  ruleDisabledReason,
} from './scopeRules.ts'
import { ScopeStatusText } from './ScopeStatusText.tsx'

type ScopeEditorProps = {
  rules: ScopeRule[]
  onSave: (rules: ScopeRule[]) => void
}

const NO_RULES: ScopeRule[] = []

/** The dialog that marks folders and files of the vault as in or out. */
export function openScopeEditor(app: App, props: ScopeEditorProps): void {
  app.modals.show({
    className: 'topos-agent-scope-editor-modal',
    render: (close) => <ScopeEditor {...props} onClose={close} />,
  })
}

type ScopeNode = {
  path: string
  name: string
  kind: ScopePathKind
  children: ScopeNode[]
}

function parentFolderOf(path: string): string {
  const separator = path.lastIndexOf('/')
  return separator === -1 ? '' : path.slice(0, separator)
}

function buildScopeTree(folderPaths: readonly string[], filePaths: readonly string[]): ScopeNode[] {
  const nodes = new Map<string, ScopeNode>()
  const ensureFolder = (path: string): ScopeNode => {
    const existing = nodes.get(path)
    if (existing) return existing
    const node: ScopeNode = {
      path,
      name: path === '' ? '/' : (path.split('/').pop() ?? path),
      kind: 'folder',
      children: [],
    }
    nodes.set(path, node)
    if (path !== '') {
      ensureFolder(parentFolderOf(path)).children.push(node)
    }
    return node
  }

  ensureFolder('')
  for (const path of [...folderPaths].sort((a, b) => a.length - b.length)) {
    if (path === '') continue
    ensureFolder(path)
  }
  for (const path of filePaths) {
    const normalized = normalizeScopePath(path)
    ensureFolder(parentFolderOf(normalized)).children.push({
      path: normalized,
      name: normalized.split('/').pop() ?? normalized,
      kind: 'file',
      children: [],
    })
  }

  const sortRecursively = (list: ScopeNode[]) => {
    list.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    for (const node of list) sortRecursively(node.children)
  }
  const roots = nodes.get('')?.children ?? []
  sortRecursively(roots)
  return roots
}

function filterScopeTree(nodes: readonly ScopeNode[], query: string, onlyWithRules: boolean, rules: readonly ScopeRule[]): ScopeNode[] {
  if (!query && !onlyWithRules) return [...nodes]
  const lowered = query.toLowerCase()
  const visit = (node: ScopeNode): ScopeNode | null => {
    const children = node.children.map(visit).filter((child): child is ScopeNode => child !== null)
    const matchesQuery = !query || node.name.toLowerCase().includes(lowered) || node.path.toLowerCase().includes(lowered)
    const matchesRuleFilter = !onlyWithRules || findRuleKind(rules, node.path) !== null
    const selfVisible = matchesQuery && matchesRuleFilter
    if (!selfVisible && children.length === 0) return null
    return { ...node, children }
  }
  return nodes.map(visit).filter((node): node is ScopeNode => node !== null)
}

function HighlightedName({ name, query }: { name: string; query: string }) {
  if (!query) return <>{name}</>
  const index = name.toLowerCase().indexOf(query.toLowerCase())
  if (index < 0) return <>{name}</>
  return (
    <>
      {name.slice(0, index)}
      <mark className="topos-agent-scope-highlight">{name.slice(index, index + query.length)}</mark>
      {name.slice(index + query.length)}
    </>
  )
}

function ScopeEditor({ rules: initialRules, onSave, onClose }: ScopeEditorProps & { onClose: () => void }) {
  const app = useApp()
  const { t } = useLanguage()
  const isMobile = Platform.isMobile
  const [rules, setRules] = useState<ScopeRule[]>(initialRules)
  const [query, setQuery] = useState('')
  const [onlyWithRules, setOnlyWithRules] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [pulseCount, setPulseCount] = useState(0)
  const rulesRef = useRef(rules)
  rulesRef.current = rules

  const candidateFiles = useMemo(() => app.vault.getFiles().map((file) => file.path), [app])
  const roots = useMemo(
    () =>
      buildScopeTree(
        app.vault.getFolders().map((folder) => folder.path),
        candidateFiles,
      ),
    [app, candidateFiles],
  )
  const folderCounts = useMemo(() => buildFolderFileCounts(candidateFiles), [candidateFiles])
  const pathKinds = useMemo(() => {
    const map = new Map<string, ScopePathKind>()
    const visit = (list: readonly ScopeNode[]) => {
      for (const node of list) {
        map.set(node.path, node.kind)
        visit(node.children)
      }
    }
    visit(roots)
    return map
  }, [roots])
  const pathKind = useCallback((path: string): ScopePathKind => pathKinds.get(normalizeScopePath(path)) ?? 'folder', [pathKinds])

  const commitRules = useCallback((next: ScopeRule[]) => {
    const hadInclude = hasIncludeRule(rulesRef.current)
    setRules(next)
    if (!hadInclude && hasIncludeRule(next)) {
      setPulseCount((count) => count + 1)
    }
  }, [])

  const setMark = useCallback(
    (path: string, kind: ScopeRuleKind | null) => {
      commitRules(applyRule(rulesRef.current, path, kind))
    },
    [commitRules],
  )

  const toggleMark = useCallback(
    (path: string, kind: ScopeRuleKind) => {
      const current = findRuleKind(rulesRef.current, path)
      setMark(path, current === kind ? null : kind)
    },
    [setMark],
  )

  const describeReason = useCallback(
    (path: string, kind: ScopeRuleKind): string | null => {
      const reason = ruleDisabledReason(path, kind, rules)
      if (!reason) return null
      const ancestorName = reason.ancestor === '' ? '/' : (reason.ancestor.split('/').pop() ?? reason.ancestor)
      return t(
        reason.kind === 'excludedAncestor' ? 'settings.scope.reasonExcludedAncestor' : 'settings.scope.reasonIncludedAncestor',
        reason.kind === 'excludedAncestor' ? '父级「{{name}}」已排除' : '已由父级「{{name}}」包含',
      ).replace('{{name}}', ancestorName)
    },
    [rules, t],
  )

  const openRowMenu = useCallback(
    (path: string, at: { clientX: number; clientY: number }) => {
      const own = findRuleKind(rulesRef.current, path)
      const items = (['include', 'exclude'] as const).map((kind) => {
        const reason = describeReason(path, kind)
        const label = t(`settings.scope.${kind}`, kind === 'include' ? '包含' : '排除')
        return {
          title: reason ? `${label} · ${reason}` : label,
          icon: kind === 'include' ? 'check' : 'ban',
          checked: own === kind,
          disabled: reason !== null,
          onClick: () => setMark(path, kind),
        }
      })
      app.showMenu(
        own
          ? [
              ...items,
              {
                title: t('settings.scope.clearMark', '清除标记'),
                icon: 'x',
                onClick: () => setMark(path, null),
              },
            ]
          : items,
        at,
      )
    },
    [app, describeReason, setMark, t],
  )

  const toggleExpanded = useCallback((path: string) => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  const setExpandedState = useCallback((path: string, open: boolean) => {
    setExpanded((previous) => {
      if (previous.has(path) === open) return previous
      const next = new Set(previous)
      if (open) next.add(path)
      else next.delete(path)
      return next
    })
  }, [])

  const trimmedQuery = query.trim()
  const filteredRoots = useMemo(
    () => filterScopeTree(roots, trimmedQuery, onlyWithRules, rules),
    [roots, trimmedQuery, onlyWithRules, rules],
  )
  // Searching or filtering shows every surviving branch without touching the
  // user's own expansion set, so clearing the box restores what they had open.
  const forceExpanded = trimmedQuery !== '' || onlyWithRules

  const estimate = useMemo(() => estimateFiles(candidateFiles, rules), [candidateFiles, rules])
  const includeCount = rules.filter((rule) => rule.kind === 'include').length
  const excludeCount = rules.length - includeCount
  const showsOnlyMode = hasIncludeRule(rules)

  const renderNodes = (nodes: readonly ScopeNode[]): ReactNode => (
    <ul className="topos-agent-scope-tree-list">
      {nodes.map((node) => {
        const hasChildren = node.children.length > 0
        const isOpen = forceExpanded || expanded.has(node.path)
        const own = findRuleKind(rules, node.path)
        const effective = effectiveState(node.path, rules)
        const followsName =
          !own && effective.source !== null
            ? effective.source === ''
              ? '/'
              : (effective.source.split('/').pop() ?? effective.source)
            : null
        const rowClassNames = [
          'topos-agent-scope-row',
          effective.state === 'include' ? 'topos-agent-is-effective-include' : 'topos-agent-is-effective-exclude',
          own ? 'topos-agent-has-rule' : '',
          node.kind === 'file' ? 'topos-agent-is-file' : '',
        ]
          .filter(Boolean)
          .join(' ')

        return (
          <li key={node.path} className="topos-agent-scope-tree-item">
            <div
              className={rowClassNames}
              role="treeitem"
              aria-expanded={hasChildren ? isOpen : undefined}
              aria-selected={own !== null}
              tabIndex={0}
              onClick={(event) => {
                if (!isMobile) return
                openRowMenu(node.path, event)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  const rect = event.currentTarget.getBoundingClientRect()
                  openRowMenu(node.path, {
                    clientX: rect.left,
                    clientY: rect.bottom,
                  })
                  return
                }
                if (event.key === 'ArrowRight' && hasChildren) {
                  event.preventDefault()
                  setExpandedState(node.path, true)
                  return
                }
                if (event.key === 'ArrowLeft' && hasChildren) {
                  event.preventDefault()
                  setExpandedState(node.path, false)
                }
              }}
            >
              <button
                type="button"
                className={`topos-agent-scope-row-toggle${hasChildren ? '' : ' topos-agent-is-blank'}`}
                tabIndex={-1}
                aria-hidden={!hasChildren}
                onClick={(event) => {
                  event.stopPropagation()
                  if (hasChildren) toggleExpanded(node.path)
                }}
              >
                {hasChildren ? isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} /> : null}
              </button>
              <span className="topos-agent-scope-row-icon" aria-hidden="true">
                {node.kind === 'file' ? <FileText size={14} /> : isOpen && hasChildren ? <FolderOpen size={14} /> : <Folder size={14} />}
              </span>
              <span className="topos-agent-scope-row-name" title={node.path}>
                <HighlightedName name={node.name} query={trimmedQuery} />
              </span>
              {node.kind === 'folder' ? <span className="topos-agent-scope-row-count">{folderCounts.get(node.path) ?? 0}</span> : null}
              {followsName && !isMobile ? (
                <span className="topos-agent-scope-row-follows">
                  {t('settings.scope.follows', '跟随「{{name}}」').replace('{{name}}', followsName)}
                </span>
              ) : null}
              {isMobile ? (
                <span className="topos-agent-scope-row-state">
                  {own ? (
                    <span className={`topos-agent-scope-badge topos-agent-is-${own}`}>
                      {t(`settings.scope.${own}`, own === 'include' ? '包含' : '排除')}
                    </span>
                  ) : followsName ? (
                    <span className="topos-agent-scope-row-follows">
                      {t('settings.scope.follows', '跟随「{{name}}」').replace('{{name}}', followsName)}
                    </span>
                  ) : null}
                  <ChevronRight size={14} />
                </span>
              ) : (
                <span className="topos-agent-scope-row-marks">
                  {(['include', 'exclude'] as const).map((kind) => {
                    const reason = describeReason(node.path, kind)
                    const label = t(`settings.scope.${kind}`, kind === 'include' ? '包含' : '排除')
                    return (
                      <button
                        key={kind}
                        type="button"
                        className={`topos-agent-scope-mark topos-agent-is-${kind}${own === kind ? ' topos-agent-is-active' : ''}`}
                        disabled={reason !== null}
                        title={reason ?? (own === kind ? t('settings.scope.clickAgainToClear', '再点一次取消') : label)}
                        onClick={(event) => {
                          event.stopPropagation()
                          toggleMark(node.path, kind)
                        }}
                      >
                        {kind === 'include' ? <Check size={12} /> : <Ban size={12} />}
                        <span>{label}</span>
                      </button>
                    )
                  })}
                </span>
              )}
            </div>
            {hasChildren && isOpen ? <div className="topos-agent-scope-children">{renderNodes(node.children)}</div> : null}
          </li>
        )
      })}
    </ul>
  )

  return (
    <div className="topos-agent-scope-editor">
      <div className="topos-agent-scope-editor-head">
        <div className="topos-agent-scope-editor-title">{t('settings.scope.modalTitle.agent', '编辑工作区作用域')}</div>
        <div className="topos-agent-scope-editor-subtitle">
          {t('settings.scope.modalSubtitle.agent', '可以精确到单个文件；文件默认跟随所在文件夹。')}
        </div>
      </div>

      <div
        key={pulseCount}
        className={`topos-agent-scope-status topos-agent-scope-status--block${
          showsOnlyMode ? ' topos-agent-is-only' : ''
        }${pulseCount > 0 ? ' topos-agent-is-flip' : ''}`}
      >
        <span className="topos-agent-scope-status-icon" aria-hidden="true">
          {showsOnlyMode ? <Target size={14} /> : <Globe size={14} />}
        </span>
        <span className="topos-agent-scope-status-text">
          <ScopeStatusText rules={rules} pathKind={pathKind} estimate={estimate} />
        </span>
        {isSameRules(rules, NO_RULES) ? null : (
          <button
            type="button"
            className="topos-agent-scope-status-reset"
            title={t('settings.scope.resetTitle', '恢复默认范围，清除所有自定义规则')}
            onClick={() => commitRules(NO_RULES)}
          >
            {t('settings.scope.reset', '重置')}
          </button>
        )}
      </div>

      <div className="topos-agent-scope-tools">
        <label className="topos-agent-scope-search">
          <Search size={14} />
          <input
            type="text"
            value={query}
            placeholder={t('settings.scope.searchFoldersOrFiles', '搜索文件夹或文件…')}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <button
          type="button"
          className={`topos-agent-scope-filter${onlyWithRules ? ' topos-agent-is-active' : ''}`}
          aria-pressed={onlyWithRules}
          onClick={() => setOnlyWithRules((previous) => !previous)}
        >
          <Filter size={14} />
          <span className="topos-agent-scope-filter-label">{t('settings.scope.onlyWithRules', '只看有规则的')}</span>
        </button>
      </div>

      <div className="topos-agent-scope-tree" role="tree">
        {filteredRoots.length > 0 ? (
          renderNodes(filteredRoots)
        ) : (
          <div className="topos-agent-scope-tree-empty">
            {onlyWithRules && trimmedQuery === ''
              ? t('settings.scope.noRuleYet', '还没有任何规则')
              : t('settings.scope.noMatch.agent', '没有匹配的文件夹或文件')}
          </div>
        )}
      </div>

      <div className="topos-agent-scope-editor-footer">
        <div className="topos-agent-scope-editor-counts">
          <span className="topos-agent-scope-badge topos-agent-is-include">
            <Check size={12} />
            {`${t('settings.scope.include', '包含')} ${includeCount}`}
          </span>
          <span className="topos-agent-scope-badge topos-agent-is-exclude">
            <Ban size={12} />
            {`${t('settings.scope.exclude', '排除')} ${excludeCount}`}
          </span>
          <span className="topos-agent-scope-editor-estimate">{`≈ ${estimate.matched} / ${estimate.total}`}</span>
        </div>
        <div className="topos-agent-scope-editor-actions">
          <button type="button" onClick={onClose}>
            {t('common.cancel', '取消')}
          </button>
          <button
            type="button"
            className="topos-agent-button topos-agent-is-primary"
            onClick={() => {
              onSave(rules)
              onClose()
            }}
          >
            {t('common.save', '保存')}
          </button>
        </div>
      </div>
    </div>
  )
}
