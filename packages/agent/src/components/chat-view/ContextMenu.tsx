import { ChevronRight } from '../../platform/icons.tsx'
import { Scope } from '../../platform/app.ts'
import { type ReactNode, type RefObject, createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { layerRoot, useLayer, type Anchor } from '@topos/ui'

import { useApp } from '../../contexts/app-context.tsx'
import { getNodeDocument, getNodeWindow } from '../../utils/dom/window-context.ts'

/** 没有指针坐标时，菜单与锚点元素的间距 */
const ANCHOR_GAP = 6
/** 菜单的内边距加边框是 5px：二级菜单盖住一级菜单的边缘 3px，指针移过去不会落到缝里；它的第一项与触发它的那一项对齐 */
const SUBMENU_OFFSET = { mainAxis: 2, crossAxis: -5 }
const SUBMENU_OPEN_DELAY_MS = 80
/** 指针斜着移向二级菜单时会划过别的项，等一会儿再收 */
const SUBMENU_CLOSE_DELAY_MS = 250
const SUBMENU_TRIGGER_SELECTOR = 'button[aria-haspopup="menu"]'

export type ContextMenuAnchor = {
  /** 菜单属于哪个元素：没有指针坐标时挂在它下方，放不下就翻到上方 */
  element: HTMLElement
  /** 右键的位置（视口坐标）。⋯ 按钮和移动端长按没有 */
  pointer?: { x: number; y: number }
}

/** 关菜单的原因：Esc 要把焦点送回去，点外面、滚动不要 */
export type ContextMenuCloseReason = 'escape' | 'outside'

export type ContextMenuKeyHandlers = {
  onEscape: () => void
  onMove: (key: 'ArrowUp' | 'ArrowDown' | 'Home' | 'End') => void
  onEnterSubmenu: () => void
  onLeaveSubmenu: () => void
}

/**
 * 菜单打开期间 push 的 scope。Escape 只关菜单，不落到下面那一层；上下箭头在
 * 菜单项之间移动，不改列表高亮；左右箭头进出二级菜单。
 */
export function registerContextMenuKeys(scope: { register: Scope['register'] }, handlers: ContextMenuKeyHandlers): void {
  scope.register([], 'Escape', () => {
    handlers.onEscape()
    return false
  })
  const move = (key: 'ArrowUp' | 'ArrowDown' | 'Home' | 'End'): false => {
    handlers.onMove(key)
    return false
  }
  scope.register([], 'ArrowUp', () => move('ArrowUp'))
  scope.register([], 'ArrowDown', () => move('ArrowDown'))
  scope.register([], 'Home', () => move('Home'))
  scope.register([], 'End', () => move('End'))
  scope.register([], 'ArrowRight', () => {
    handlers.onEnterSubmenu()
    return false
  })
  scope.register([], 'ArrowLeft', () => {
    handlers.onLeaveSubmenu()
    return false
  })
}

/**
 * 菜单项的键盘移动，由 menu scope 调用，不依赖菜单节点是否在 popout 里接到了
 * React 事件。
 */
export function navigateContextMenu(menu: HTMLElement, key: 'ArrowUp' | 'ArrowDown' | 'Home' | 'End'): void {
  const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
  if (items.length === 0) return
  const currentIndex = items.findIndex((item) => item === menu.ownerDocument.activeElement)
  let nextIndex = 0
  if (key === 'End') {
    nextIndex = items.length - 1
  } else if (key === 'ArrowUp') {
    nextIndex = currentIndex <= 0 ? items.length - 1 : currentIndex - 1
  } else if (key === 'ArrowDown') {
    nextIndex = currentIndex === -1 || currentIndex === items.length - 1 ? 0 : currentIndex + 1
  }
  items[nextIndex]?.focus({ preventScroll: true })
}

type SubmenuController = {
  /** 菜单和二级菜单共同的容器，二级菜单 Portal 到这里 */
  layer: HTMLElement | null
  openId: string | null
  /** 指针悬停触发：过一会儿再展开（id）或收起（null） */
  schedule: (id: string | null) => void
  cancelSchedule: () => void
  /** 点击、键盘触发：立即 */
  setOpen: (id: string | null) => void
}

const SubmenuContext = createContext<SubmenuController | null>(null)
/** 二级菜单里的项不参与收起二级菜单 */
const InSubmenuContext = createContext(false)

/**
 * 侧边栏的右键 / ⋯ 菜单外壳：打开期间压一层 keymap scope，
 * 点菜单外、滚动时关闭。
 */
export function ContextMenu({
  anchor,
  label,
  onClose,
  children,
}: {
  anchor: ContextMenuAnchor
  label: string
  onClose: (reason: ContextMenuCloseReason) => void
  children: ReactNode
}) {
  const app = useApp()
  const labelId = useId()
  const [layer, setLayer] = useState<HTMLDivElement | null>(null)
  const layerRef = useRef(layer)
  layerRef.current = layer
  const menuRef = useRef<HTMLDivElement>(null)
  const [openSubmenuId, setOpenSubmenuId] = useState<string | null>(null)
  const submenuTimerRef = useRef<(() => void) | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const { element, pointer } = anchor
  const at = useMemo<Anchor>(() => (pointer ? { target: element, clientX: pointer.x, clientY: pointer.y } : element), [element, pointer])
  useLayer(menuRef, at, 'bottom-start', pointer ? 0 : ANCHOR_GAP)

  const returnFocusRef = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const before = document.activeElement
    // Safari 点按钮不给焦点，这时还给锚点
    if (!menuRef.current?.contains(before)) returnFocusRef.current = before === document.body ? anchor.element : (before as HTMLElement)
    menuRef.current?.focus({ preventScroll: true })
  }, [anchor])

  const submenus = useMemo<SubmenuController>(() => {
    const cancelSchedule = () => {
      submenuTimerRef.current?.()
      submenuTimerRef.current = null
    }
    return {
      layer,
      openId: openSubmenuId,
      cancelSchedule,
      schedule: (id) => {
        cancelSchedule()
        if (id === openSubmenuId) return
        const ownerWindow = getNodeWindow(layer)
        const timer = ownerWindow.setTimeout(() => setOpenSubmenuId(id), id === null ? SUBMENU_CLOSE_DELAY_MS : SUBMENU_OPEN_DELAY_MS)
        submenuTimerRef.current = () => ownerWindow.clearTimeout(timer)
      },
      setOpen: (id) => {
        cancelSchedule()
        setOpenSubmenuId(id)
      },
    }
  }, [layer, openSubmenuId])
  const submenusRef = useRef(submenus)
  submenusRef.current = submenus

  useEffect(() => () => submenuTimerRef.current?.(), [])

  useEffect(() => {
    const scope = new Scope()
    registerContextMenuKeys(scope, {
      onEscape: () => {
        returnFocusRef.current?.focus({ preventScroll: true })
        onCloseRef.current('escape')
      },
      // 焦点在二级菜单里就在二级菜单里移动
      onMove: (key) => {
        const active = layerRef.current?.ownerDocument.activeElement
        const menu = active?.closest<HTMLElement>('[role="menu"]') ?? menuRef.current
        if (menu && layerRef.current?.contains(menu)) {
          navigateContextMenu(menu, key)
        } else if (menuRef.current) {
          navigateContextMenu(menuRef.current, key)
        }
      },
      onEnterSubmenu: () => {
        const active = layerRef.current?.ownerDocument.activeElement
        if (active?.matches(SUBMENU_TRIGGER_SELECTOR) && menuRef.current?.contains(active)) {
          ;(active as HTMLElement).click()
        }
      },
      onLeaveSubmenu: () => {
        const menu = menuRef.current
        const active = menu?.ownerDocument.activeElement
        if (!menu || !active || menu.contains(active)) return
        menu.querySelector<HTMLElement>(`${SUBMENU_TRIGGER_SELECTOR}[aria-expanded="true"]`)?.focus({ preventScroll: true })
        submenusRef.current.setOpen(null)
      },
    })
    app.keymap.pushScope(scope)
    return () => app.keymap.popScope(scope)
  }, [app])

  useEffect(() => {
    const ownerDocument = getNodeDocument(anchor.element)
    // popout 里的元素属于另一个窗口的构造器，判断都不能用 instanceof
    const isInMenu = (target: EventTarget | null) => layerRef.current?.contains(target as Node | null) === true
    const handlePointerDown = (event: PointerEvent) => {
      if (isInMenu(event.target)) return
      // 打开这个菜单的按钮自己负责收起，在这里关掉的话它的 click 会再打开
      if (event.button === 0 && (event.target as Element | null)?.closest('[aria-haspopup="menu"][aria-expanded="true"]')) {
        return
      }
      onCloseRef.current('outside')
    }
    // 滚动发生在外层容器上，scroll 不冒泡，用捕获阶段监听
    const handleScroll = (event: Event) => {
      if (!isInMenu(event.target)) onCloseRef.current('outside')
    }
    ownerDocument.addEventListener('pointerdown', handlePointerDown, true)
    ownerDocument.addEventListener('scroll', handleScroll, true)
    return () => {
      ownerDocument.removeEventListener('pointerdown', handlePointerDown, true)
      ownerDocument.removeEventListener('scroll', handleScroll, true)
    }
  }, [anchor])

  return createPortal(
    <div
      ref={setLayer}
      // React 事件会沿组件树冒泡出 Portal：菜单里的点击不能落到列表行上，菜单里的
      // 焦点也不能让所在列表以为焦点还在自己这里
      onClick={(event) => event.stopPropagation()}
      onFocus={(event) => event.stopPropagation()}
      onBlur={(event) => event.stopPropagation()}
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      <div
        ref={menuRef}
        className="topos-agent-chat-list-ctx-menu topos-agent-is-open"
        role="menu"
        tabIndex={-1}
        // 不用 aria-label：Obsidian 会把它显示成悬停提示
        aria-labelledby={labelId}
      >
        <span id={labelId} className="topos-agent-sr-only">
          {label}
        </span>
        <SubmenuContext.Provider value={submenus}>{children}</SubmenuContext.Provider>
      </div>
    </div>,
    layerRoot(anchor.element),
  )
}

export function ContextMenuItem({
  icon,
  label,
  trailing,
  danger = false,
  confirming = false,
  disabled = false,
  onClick,
}: {
  icon: ReactNode
  label: string
  trailing?: ReactNode
  danger?: boolean
  /** 两步确认的第二步 */
  confirming?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  const submenus = useContext(SubmenuContext)
  const inSubmenu = useContext(InSubmenuContext)
  return (
    <button
      type="button"
      role="menuitem"
      // 悬停到别的项，收起展开着的二级菜单
      onPointerEnter={inSubmenu ? undefined : () => submenus?.schedule(null)}
      className={`${danger ? 'topos-agent-is-danger' : ''}${confirming ? ' topos-agent-is-confirming' : ''}`}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      <span className="topos-agent-chat-list-ctx-menu-label">{label}</span>
      {trailing}
    </button>
  )
}

/** 展开二级菜单的一项：悬停、点击、右箭头展开 */
export function ContextSubmenu({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  const id = useId()
  const submenus = useContext(SubmenuContext)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const submenuRef = useRef<HTMLDivElement>(null)
  /** 键盘展开的才把焦点移进去 */
  const focusOnOpenRef = useRef(false)
  const open = submenus?.openId === id

  useEffect(() => {
    if (!open || !focusOnOpenRef.current || !submenuRef.current) return
    focusOnOpenRef.current = false
    navigateContextMenu(submenuRef.current, 'Home')
  }, [open])

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') submenus?.schedule(id)
        }}
        onClick={(event) => {
          // 键盘（Enter、右箭头）触发的 click 没有点击次数
          if (event.detail === 0) {
            focusOnOpenRef.current = !open
            if (open && submenuRef.current) {
              navigateContextMenu(submenuRef.current, 'Home')
            }
          }
          submenus?.setOpen(id)
        }}
      >
        {icon}
        <span className="topos-agent-chat-list-ctx-menu-label">{label}</span>
        <ChevronRight className="topos-agent-chat-list-ctx-menu-chevron" />
      </button>
      {open && submenus.layer
        ? createPortal(
            <SubmenuSurface ref={submenuRef} trigger={triggerRef.current!} labelledBy={id} onPointerEnter={submenus.cancelSchedule}>
              {children}
            </SubmenuSurface>,
            submenus.layer,
          )
        : null}
    </>
  )
}

/** 在触发项右侧，放不下翻到左侧；都放不下（窄屏）就钳进视口，盖住一级菜单的一部分 */
function SubmenuSurface({
  ref,
  trigger,
  labelledBy,
  onPointerEnter,
  children,
}: {
  ref: RefObject<HTMLDivElement | null>
  trigger: HTMLElement
  labelledBy: string
  onPointerEnter: () => void
  children: ReactNode
}) {
  useLayer(ref, trigger, 'right-start', SUBMENU_OFFSET)
  return (
    <div
      ref={ref}
      className="topos-agent-chat-list-ctx-menu topos-agent-is-open"
      role="menu"
      aria-labelledby={labelledBy}
      onPointerEnter={onPointerEnter}
    >
      <InSubmenuContext.Provider value={true}>{children}</InSubmenuContext.Provider>
    </div>
  )
}
