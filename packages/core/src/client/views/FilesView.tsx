import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { IconButton, useFlip } from '@topos/ui'
import type { Context } from '@topos/cordis'
import { matchesHotkey } from '../hotkeys.ts'
import { basename, dirname, folderAddress, type FileEntry } from '../../shared/index.ts'
import { AddressRow } from '../framework/AddressViews.tsx'
import { addressDragProps, DropLabel, useAddressDrop, usePublishedTargets } from '../framework/ActionMenu.tsx'
import type { PageViewProps } from '../framework/views.ts'
import { PageStatus, PageToolbar } from '../layout/PageShell.tsx'
import { useObservable, useSelector, useT } from '../ui/hooks.ts'
import { currentAddress } from '../layout/tree.ts'

type Sort = 'name' | 'recent'

interface FilesState {
  /** Folders the person folded. */
  collapsed?: string[]
  /** Files by name, or the ones changed last first; folders are always by name. Default by name. */
  sort?: Sort
}

interface TreeNode {
  entry: FileEntry
  children: TreeNode[]
}

/** Names as people order them: chapter 2 before chapter 10. */
const byName = new Intl.Collator(undefined, { numeric: true })

/** A vault with more than this many folders and files opens folded the first time. */
const MANY = 60

function buildTree(entries: readonly FileEntry[], order: Sort): TreeNode[] {
  const byDir = new Map<string, TreeNode[]>()
  const nodes = entries.map((entry) => ({ entry, children: [] as TreeNode[] }))
  for (const node of nodes) {
    const dir = dirname(node.entry.path)
    byDir.set(dir, [...(byDir.get(dir) ?? []), node])
  }
  for (const node of nodes) if (node.entry.kind === 'directory') node.children = byDir.get(node.entry.path) ?? []
  const sort = (list: TreeNode[]) => {
    list.sort((a, b) => {
      if (a.entry.kind !== b.entry.kind) return a.entry.kind === 'directory' ? -1 : 1
      const recent = order === 'recent' && a.entry.kind === 'file' ? b.entry.mtime - a.entry.mtime : 0
      return recent || byName.compare(basename(a.entry.path), basename(b.entry.path))
    })
    list.forEach((node) => sort(node.children))
    return list
  }
  return sort(byDir.get('') ?? [])
}

/** A visible line of the tree: its address and depth. */
interface Line {
  address: string
  path: string
  folder: boolean
  depth: number
}

function visibleLines(nodes: TreeNode[], collapsed: ReadonlySet<string>, depth = 0): Line[] {
  return nodes.flatMap(({ entry, children }) => {
    const folder = entry.kind === 'directory'
    const line = { address: folder ? folderAddress(entry.path) : entry.path, path: entry.path, folder, depth }
    return folder && !collapsed.has(entry.path) ? [line, ...visibleLines(children, collapsed, depth + 1)] : [line]
  })
}

/**
 * The page view of a folder: the vault as a tree, from the root down. Click
 * opens a file, a middle click opens it in a new tab; ⌘/Ctrl-click and
 * Shift-click select several, and the context menu and drags act on the selection. Folders
 * take drops, offered by actions such as moving.
 */
export function FilesView({ ctx, state, onStateChange }: PageViewProps<FilesState>) {
  const t = useT(ctx)
  const entries = useObservable(ctx.vault.entries)
  const current = useSelector(ctx.workspace.layout, currentAddress)
  const [sort, setSort] = useState<Sort>(state?.sort ?? 'name')
  const tree = useMemo(() => buildTree(entries, sort), [entries, sort])
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => {
    if (state?.collapsed) return new Set(state.collapsed)
    return new Set(entries.length > MANY ? entries.filter((entry) => entry.kind === 'directory').map((entry) => entry.path) : [])
  })
  const [chosen, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [focus, setFocus] = useState<string | undefined>(undefined)
  const anchor = useRef<string | undefined>(undefined)
  const list = useRef<HTMLDivElement>(null)
  const lines = useMemo(() => visibleLines(tree, collapsed), [tree, collapsed])
  // rows that appear or go fade, the rest slide over; folding from the keyboard does not move
  const byKeyboard = useRef(false)
  useFlip(list, {
    watch: lines,
    when: () => {
      const keyboard = byKeyboard.current
      byKeyboard.current = false
      return !keyboard
    },
  })
  const root = useAddressDrop(ctx, '/')
  // the selection, without rows that went away (deleted, or folded out of sight)
  const selected = useMemo(() => {
    const live = new Set(lines.map((line) => line.address))
    return new Set([...chosen].filter((address) => live.has(address)))
  }, [chosen, lines])
  // actions pressed in the tree (F2 and the like) act on the selection, else on the focused row
  usePublishedTargets(list, () => (selected.size > 0 ? [...selected] : focus !== undefined ? [focus] : []))

  // the note that comes to the front is shown in the tree, its folders opened; folding them after that stays
  const [followed, setFollowed] = useState(current)
  if (current !== followed) {
    setFollowed(current)
    const folded = [...collapsed].filter((path) => current !== undefined && current.startsWith(`${path}/`))
    if (folded.length > 0) setCollapsed(new Set([...collapsed].filter((path) => !folded.includes(path))))
  }
  useEffect(() => {
    if (followed === undefined) return
    list.current?.querySelector(`[data-address="${CSS.escape(followed)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [followed])

  useEffect(() => onStateChange({ collapsed: [...collapsed], sort }), [collapsed, sort, onStateChange])

  const toggle = (path: string) => {
    const next = new Set(collapsed)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    setCollapsed(next)
  }

  const activate = (line: Line, newTab: boolean) => {
    if (line.folder) toggle(line.path)
    else ctx.workspace.open(line.path, { newTab })
  }

  const onRowClick = (event: MouseEvent, line: Line) => {
    setFocus(line.address)
    if (event.shiftKey && anchor.current) {
      const from = lines.findIndex((l) => l.address === anchor.current)
      const to = lines.findIndex((l) => l.address === line.address)
      const [a, b] = from < to ? [from, to] : [to, from]
      setSelected(new Set(lines.slice(a, b + 1).map((l) => l.address)))
      return
    }
    if (event.metaKey || event.ctrlKey) {
      const next = new Set(selected.size ? selected : current && lines.some((l) => l.address === current) ? [current] : [])
      if (next.has(line.address)) next.delete(line.address)
      else next.add(line.address)
      setSelected(next)
      anchor.current = line.address
      return
    }
    anchor.current = line.address
    setSelected(new Set())
    activate(line, false)
  }

  /** What an action on this row acts on: the selection when the row is in it, else the row. */
  const targetsFor = (address: string) => (selected.has(address) && selected.size > 1 ? [...selected] : [address])

  const onKeyDown = (event: KeyboardEvent) => {
    // here the undo key takes back what was done to the files, such as a move
    if (matchesHotkey(event, 'Mod+Z')) {
      event.preventDefault()
      ctx.actions.run('file.undo')
      return
    }
    byKeyboard.current = true
    const index = lines.findIndex((line) => line.address === focus)
    const line = lines[index]
    const move = (to: number) => {
      const next = lines[Math.max(0, Math.min(lines.length - 1, to))]
      if (next) setFocus(next.address)
    }
    switch (event.key) {
      case 'ArrowDown':
        move(index + 1)
        break
      case 'ArrowUp':
        move(index < 0 ? 0 : index - 1)
        break
      case 'ArrowRight':
        if (line?.folder && collapsed.has(line.path)) toggle(line.path)
        else move(index + 1)
        break
      case 'ArrowLeft':
        if (line?.folder && !collapsed.has(line.path)) toggle(line.path)
        else if (line) setFocus(lines.find((l) => l.folder && l.path === dirname(line.path))?.address ?? line.address)
        break
      case 'Enter':
        if (line) activate(line, event.metaKey || event.ctrlKey)
        break
      case 'Escape':
        setSelected(new Set())
        break
      default:
        return
    }
    event.preventDefault()
  }

  useEffect(() => {
    if (focus) list.current?.querySelector<HTMLElement>(`[data-address="${CSS.escape(focus)}"]`)?.focus()
  }, [focus])

  const folders = entries.filter((entry) => entry.kind === 'directory').map((entry) => entry.path)
  const anyOpen = folders.some((path) => !collapsed.has(path))
  const toolbar = (
    <PageToolbar>
      <IconButton icon="new" size="sm" label={t('core.file.newNote')} onClick={() => ctx.actions.run('file.new')} />
      <IconButton
        icon="folderNew"
        size="sm"
        label={t('core.file.newFolder')}
        onClick={() => ctx.actions.run('folder.newFolder', { targets: ['/'] })}
      />
      <IconButton
        icon="sort"
        size="sm"
        label={t(sort === 'name' ? 'core.files.sortName' : 'core.files.sortRecent')}
        onClick={() => setSort(sort === 'name' ? 'recent' : 'name')}
      />
      <IconButton
        icon={anyOpen ? 'foldAll' : 'unfoldAll'}
        size="sm"
        label={t(anyOpen ? 'core.files.foldAll' : 'core.files.unfoldAll')}
        disabled={folders.length === 0}
        onClick={() => setCollapsed(new Set(anyOpen ? folders : []))}
      />
    </PageToolbar>
  )
  if (entries.length === 0)
    return (
      <>
        {toolbar}
        <PageStatus status="empty" icon="folder" title={t('core.files.empty')} />
      </>
    )
  return (
    <>
      {toolbar}
      <div
        ref={list}
        className="topos-files"
        role="tree"
        aria-label={t('core.files.title')}
        aria-multiselectable="true"
        onKeyDown={onKeyDown}
        onPointerDown={() => (byKeyboard.current = false)}
        {...root.props}
        data-drop-target={root.offer ? 'true' : undefined}
      >
        {lines.map((line) => (
          <FileRow
            key={line.address}
            ctx={ctx}
            line={line}
            open={!collapsed.has(line.path)}
            current={line.address === current}
            selected={selected.has(line.address)}
            focused={line.address === focus || (focus === undefined && line === lines[0])}
            drag={targetsFor(line.address)}
            onClick={(event) => onRowClick(event, line)}
            onFocus={() => setFocus(line.address)}
            onSpring={() => toggle(line.path)}
            onAuxClick={(event) => {
              // a middle click opens a file in a new tab
              if (event.button === 1 && !line.folder) ctx.workspace.open(line.path, { newTab: true })
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              if (!selected.has(line.address)) setSelected(new Set())
              setFocus(line.address)
              ctx.actions.showMenu(targetsFor(line.address), { x: event.clientX, y: event.clientY })
            }}
          />
        ))}
        {root.offer && <DropLabel action={root.offer.action} run={root.offer.run} />}
      </div>
    </>
  )
}

function FileRow({
  ctx,
  line,
  open,
  current,
  selected,
  focused,
  drag,
  onClick,
  onFocus,
  onSpring,
  onAuxClick,
  onContextMenu,
}: {
  ctx: Context
  line: Line
  open: boolean
  current: boolean
  selected: boolean
  focused: boolean
  drag: string[]
  onClick: (event: MouseEvent) => void
  onFocus: () => void
  /** Something is held over this folded folder: open it. */
  onSpring: () => void
  onAuxClick: (event: MouseEvent) => void
  onContextMenu: (event: MouseEvent) => void
}) {
  const drop = useAddressDrop(ctx, line.address)
  const folderDrop = line.folder ? drop : undefined
  const waiting = folderDrop?.offer !== undefined && !open
  const spring = useRef(onSpring)
  useEffect(() => {
    spring.current = onSpring
  })
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => spring.current(), 700)
    return () => clearTimeout(timer)
  }, [waiting])
  return (
    <AddressRow
      address={line.address}
      type="extension"
      data-flip={line.address}
      role="treeitem"
      aria-selected={selected || current}
      aria-expanded={line.folder ? open : undefined}
      aria-level={line.depth + 1}
      tabIndex={focused ? 0 : -1}
      depth={line.depth}
      // the lines that lead up to the folders it is in
      style={{ '--topos-depth': line.depth } as CSSProperties}
      disclosure={line.folder ? (open ? 'open' : 'closed') : undefined}
      current={current}
      selected={selected}
      dropTarget={folderDrop?.offer !== undefined}
      data-path={line.path}
      data-kind={line.folder ? 'folder' : 'file'}
      onClick={onClick}
      onFocus={onFocus}
      onAuxClick={onAuxClick}
      onContextMenu={onContextMenu}
      {...addressDragProps(drag)}
      {...(folderDrop?.props ?? {})}
      // what a drop would do, named at the drop point
      trailing={folderDrop?.offer ? { kind: 'badge', text: folderDrop.offer.action.drop!.title(folderDrop.offer.run) } : undefined}
    />
  )
}
