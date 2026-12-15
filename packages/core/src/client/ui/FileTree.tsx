import { useMemo, useState, type ReactNode } from 'react'
import type { Context } from '@topos/cordis'
import type { FileEntry } from '../../shared/index.ts'
import { basename, folderAddress } from '../../shared/index.ts'
import type { PageViewProps } from '../framework/views.ts'
import { useObservable, useT } from './hooks.ts'
import { addressDragProps, DropLabel, useAddressDrop } from '../framework/ActionMenu.tsx'

interface TreeNode {
  entry: FileEntry
  children: TreeNode[]
}

function buildTree(entries: readonly FileEntry[]): TreeNode[] {
  const roots: TreeNode[] = []
  const byPath = new Map<string, TreeNode>()
  for (const entry of entries) {
    const node: TreeNode = { entry, children: [] }
    byPath.set(entry.path, node)
    const slash = entry.path.lastIndexOf('/')
    const parent = slash < 0 ? undefined : byPath.get(entry.path.slice(0, slash))
    ;(parent ? parent.children : roots).push(node)
  }
  const sort = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.entry.kind !== b.entry.kind) return a.entry.kind === 'directory' ? -1 : 1
      return basename(a.entry.path).localeCompare(basename(b.entry.path))
    })
    for (const node of nodes) sort(node.children)
  }
  sort(roots)
  return roots
}

/** The vault's files and folders; clicking a file opens it in the workspace. */
export function FileTree({ ctx }: PageViewProps) {
  const t = useT(ctx)
  const entries = useObservable(ctx.vault.entries)
  useObservable(ctx.workspace.layout)
  const activePath = ctx.workspace.current()?.address
  const tree = useMemo(() => buildTree(entries), [entries])
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())

  const toggle = (path: string) => {
    const next = new Set(collapsed)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    setCollapsed(next)
  }

  const render = (nodes: TreeNode[], depth: number) =>
    nodes.map(({ entry, children }) => {
      const name = basename(entry.path)
      if (entry.kind === 'directory') {
        const open = !collapsed.has(entry.path)
        return (
          <li key={entry.path} role="treeitem" aria-expanded={open}>
            <FolderButton ctx={ctx} path={entry.path} depth={depth} open={open} onToggle={() => toggle(entry.path)}>
              {name}
            </FolderButton>
            {open && children.length > 0 && <ul role="group">{render(children, depth + 1)}</ul>}
          </li>
        )
      }
      return (
        <li key={entry.path} role="treeitem" aria-selected={entry.path === activePath}>
          <button
            type="button"
            className="topos-tree-row topos-tree-file"
            style={{ paddingInlineStart: `${depth * 14 + 22}px` }}
            data-path={entry.path}
            data-active={entry.path === activePath}
            onClick={(event) => ctx.workspace.open(entry.path, { newTab: event.metaKey || event.ctrlKey })}
            onContextMenu={(event) => {
              event.preventDefault()
              ctx.actions.showMenu([entry.path], { x: event.clientX, y: event.clientY })
            }}
            {...addressDragProps([entry.path])}
          >
            {name.toLowerCase().endsWith('.md') ? name.slice(0, -3) : name}
          </button>
        </li>
      )
    })

  if (entries.length === 0) return <p className="topos-tree-empty">{t('core.files.empty')}</p>
  return (
    <ul className="topos-tree" role="tree">
      {render(tree, 0)}
    </ul>
  )
}

/** A folder row: toggles its children, opens its menu, is dragged, and takes drops. */
function FolderButton({
  ctx,
  path,
  depth,
  open,
  onToggle,
  children,
}: {
  ctx: Context
  path: string
  depth: number
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const address = folderAddress(path)
  const { props: drop, offer } = useAddressDrop(ctx, address)
  return (
    <button
      type="button"
      className="topos-tree-row topos-tree-folder"
      style={{ paddingInlineStart: `${depth * 14 + 8}px` }}
      data-path={path}
      data-drop-target={offer ? 'true' : undefined}
      onClick={onToggle}
      onContextMenu={(event) => {
        event.preventDefault()
        ctx.actions.showMenu([address], { x: event.clientX, y: event.clientY })
      }}
      {...addressDragProps([address])}
      {...drop}
    >
      <span className="topos-tree-chevron" data-open={open} aria-hidden="true" />
      {children}
      {offer && <DropLabel action={offer.action} run={offer.run} />}
    </button>
  )
}
