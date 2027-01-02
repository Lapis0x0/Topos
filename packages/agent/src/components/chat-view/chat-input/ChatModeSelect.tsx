import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Bot, ChevronDown, ChevronUp, InfinityIcon, ListTodo, MessageSquare, Pencil } from '../../../platform/icons.tsx'
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useLanguage } from '../../../contexts/language-context.tsx'
import type { ChatModeSelectValue, ToolChatMode } from '../../../core/agent/chat-mode.ts'
import type { ChatRuntimeCapabilities } from '../../../core/cli-runtime/capabilities.ts'
import { isToolChatMode } from '../../../core/agent/chat-mode.ts'
import { getNodeWindow } from '../../../utils/dom/window-context.ts'
import { YoloDropdownContent } from '../../common/popover/index.ts'

export const CLAUDE_CODE_CHAT_MODES: readonly ChatModeSelectValue[] = ['agent', 'plan']

export const CODEX_CHAT_MODES: readonly ChatModeSelectValue[] = ['agent']

/** Topos's own agent: approving everything is a mode of its own, by name, rather than a switch on Agent. */
export const TOPOS_CHAT_MODES: readonly ChatModeSelectValue[] = ['ask', 'agent', 'agent-yolo']

export const chatModesOf = ({ supportsAskMode, supportsPlanMode }: ChatRuntimeCapabilities): readonly ChatModeSelectValue[] =>
  supportsAskMode ? TOPOS_CHAT_MODES : supportsPlanMode ? CLAUDE_CODE_CHAT_MODES : CODEX_CHAT_MODES

/**
 * Whether the menu shows YOLO switches at all. Each tool mode owns its own
 * trust profile and carries its own switch (see `YoloByMode`), so this is a
 * whole-menu gate rather than a per-card one: Plan and module chat modes
 * bring their own permission model and hide the switches entirely while
 * selected. Which cards then get a switch follows from `isToolChatMode`
 * alone — a card that is not listed cannot render one anyway.
 */
export const shouldShowYoloToggle = (mode: ChatModeSelectValue): boolean => mode !== 'plan'

export const isYoloModeActive = (showYoloControl: boolean, mode: ChatModeSelectValue, yoloEnabled: boolean): boolean =>
  showYoloControl && isToolChatMode(mode) && yoloEnabled

/**
 * The switch state of every tool mode's trust profile, keyed by mode. Both
 * cards show their own value at all times regardless of which mode is
 * selected, so flipping one is a pure preference edit on that mode and never
 * a mode switch. A key may be absent on surfaces that do not offer the mode
 * (Quick Ask and the CLI runtimes have no Max).
 */
export type YoloByMode = Readonly<Partial<Record<ToolChatMode, boolean>>>

type ModeOption = {
  value: ChatModeSelectValue
  labelKey: string
  labelFallback: string
  descKey: string
  descFallback: string
  icon: React.ReactNode
}

const MODE_OPTIONS: ModeOption[] = [
  {
    value: 'ask',
    labelKey: 'chatMode.ask',
    labelFallback: 'Ask',
    descKey: 'chatMode.askDesc',
    descFallback: 'Looks things up, changes nothing',
    icon: <MessageSquare size={16} />,
  },
  {
    value: 'agent',
    labelKey: 'chatMode.agent',
    labelFallback: 'Agent',
    descKey: 'chatMode.agentDesc',
    descFallback: 'Tools for complex tasks',
    icon: <Bot size={16} />,
  },
  {
    value: 'agent-yolo',
    labelKey: 'chatMode.agentYolo',
    labelFallback: 'Agent (YOLO)',
    descKey: 'chatMode.agentYoloDesc',
    descFallback: 'Changes files and runs commands without asking',
    icon: <InfinityIcon size={16} />,
  },
  {
    value: 'plan',
    labelKey: 'chatMode.plan',
    labelFallback: 'Plan',
    descKey: 'chatMode.planDesc',
    descFallback: 'Explore and design before editing',
    icon: <ListTodo size={16} />,
  },
]

/**
 * Arrow-key navigation addresses every focusable row: the mode cards plus one
 * key per tool mode's YOLO switch, so the two switches never collide.
 */
type NavKey = string
const yoloNavKey = (mode: ToolChatMode): NavKey => `yolo:${mode}`

/** A way to use the input box that is not the agent's. */
export interface ExtraMode {
  id: string
  label: string
  description?: string
}

export const ChatModeSelect = forwardRef<
  HTMLButtonElement,
  {
    /** One of the modes, or the id of an extra one. */
    mode: string
    onChange: (mode: ChatModeSelectValue) => void
    /** What the owner of the input box does itself, after the modes of the agent. */
    extraModes?: readonly ExtraMode[]
    onExtraModeChange?: (id: string) => void
    availableModes?: readonly ChatModeSelectValue[]
    yoloByMode: YoloByMode
    onYoloChange: (mode: ToolChatMode, enabled: boolean) => void
    showYoloToggle?: boolean
    triggerLabel?: string
    popoverClassName?: string
    onArrowDownWhenClosed?: () => boolean
    onMenuOpenChange?: (isOpen: boolean) => void
    onKeyDown?: (event: React.KeyboardEvent<HTMLButtonElement>, isMenuOpen: boolean) => void
    container?: HTMLElement
    side?: 'top' | 'bottom' | 'left' | 'right'
    sideOffset?: number
    align?: 'start' | 'center' | 'end'
    alignOffset?: number
  }
>(
  (
    {
      mode,
      onChange,
      extraModes,
      onExtraModeChange,
      availableModes = CLAUDE_CODE_CHAT_MODES,
      yoloByMode,
      onYoloChange,
      showYoloToggle = true,
      triggerLabel,
      popoverClassName,
      onArrowDownWhenClosed,
      onMenuOpenChange,
      onKeyDown,
      container,
      side = 'top',
      sideOffset = 4,
      align = 'start',
      alignOffset = -12,
    },
    ref,
  ) => {
    const { t } = useLanguage()
    const [isOpen, setIsOpen] = useState(false)
    const triggerRef = useRef<HTMLButtonElement | null>(null)
    const visibleOptions = useMemo(() => MODE_OPTIONS.filter((option) => availableModes.includes(option.value)), [availableModes])
    const showYoloControl = showYoloToggle && shouldShowYoloToggle(mode as ChatModeSelectValue)
    // Each tool-mode card owns a switch, so the switch follows its own card in
    // the arrow-key order instead of sitting at the end of the list.
    const navOrder = useMemo(() => {
      const keys: NavKey[] = []
      for (const option of visibleOptions) {
        keys.push(option.value)
        if (showYoloControl && isToolChatMode(option.value)) {
          keys.push(yoloNavKey(option.value))
        }
      }
      for (const { id } of extraModes ?? []) keys.push(id)
      return keys
    }, [extraModes, showYoloControl, visibleOptions])
    const itemRefs = useRef<Partial<Record<NavKey, HTMLElement | null>>>({})

    const setTriggerRef = useCallback(
      (node: HTMLButtonElement | null) => {
        triggerRef.current = node
        if (typeof ref === 'function') {
          ref(node)
        } else if (ref) {
          ref.current = node
        }
      },
      [ref],
    )

    const currentOption = visibleOptions.find((opt) => opt.value === mode) ?? visibleOptions[0]
    const currentExtra = extraModes?.find(({ id }) => id === mode)

    const focusSelectedItem = useCallback(() => {
      const target = itemRefs.current[mode]
      if (!target) return
      target.focus({ preventScroll: true })
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }, [mode])

    const focusByDelta = useCallback(
      (delta: number) => {
        const ownerWindow = getNodeWindow(triggerRef.current)
        const activeEl = ownerWindow.document.activeElement
        let currentIndex = navOrder.findIndex((key) => itemRefs.current[key] === activeEl)
        if (currentIndex < 0) {
          const modeIndex = navOrder.findIndex((key) => key === mode)
          currentIndex = modeIndex >= 0 ? modeIndex : 0
        }
        const nextIndex = (currentIndex + delta + navOrder.length) % navOrder.length
        const target = itemRefs.current[navOrder[nextIndex]]
        if (target) {
          target.focus({ preventScroll: true })
          target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        }
      },
      [mode, navOrder],
    )

    useEffect(() => {
      if (!isOpen) return
      const ownerWindow = getNodeWindow(triggerRef.current)
      const rafId = ownerWindow.requestAnimationFrame(() => {
        focusSelectedItem()
      })
      return () => ownerWindow.cancelAnimationFrame(rafId)
    }, [focusSelectedItem, isOpen])

    const handleOpenChange = (open: boolean) => {
      setIsOpen(open)
      onMenuOpenChange?.(open)
    }

    const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'ArrowDown' && onArrowDownWhenClosed?.()) {
        event.preventDefault()
        return
      }

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (onKeyDown) {
          onKeyDown(event, isOpen)
        }
        if (event.defaultPrevented) {
          return
        }

        if (!isOpen) {
          event.preventDefault()
          setIsOpen(true)
          return
        }
        event.preventDefault()
        focusSelectedItem()
        return
      }

      if (isOpen && event.key === 'Escape') {
        event.preventDefault()
        handleOpenChange(false)
        return
      }

      if (onKeyDown) {
        onKeyDown(event, isOpen)
      }
    }

    const selectMode = (next: ChatModeSelectValue) => {
      onChange(next)
      handleOpenChange(false)
    }

    const handleYoloToggle = (toggleMode: ToolChatMode) => {
      // Behavior A: YOLO is orthogonal. Toggling it never changes the
      // capability mode — including on a card that is not the selected one,
      // where it edits only that mode's stored trust profile — and keeps the
      // menu open so the switch state is visible.
      onYoloChange(toggleMode, !(yoloByMode[toggleMode] ?? false))
    }

    const handleListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        event.stopPropagation()
        focusByDelta(1)
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        focusByDelta(-1)
      }
    }
    // The trigger's ∞ badge reflects the selected mode only — the other
    // card's switch is a stored preference, not something in effect now.
    const isYoloActive = isYoloModeActive(showYoloControl, mode as ChatModeSelectValue, mode === 'agent' && (yoloByMode.agent ?? false))

    return (
      <DropdownMenu.Root open={isOpen} onOpenChange={handleOpenChange}>
        <DropdownMenu.Trigger
          ref={setTriggerRef}
          className="topos-agent-chat-input-model-select topos-agent-chat-mode-select"
          data-mode={mode}
          data-yolo={isYoloActive ? 'on' : 'off'}
          onKeyDown={handleTriggerKeyDown}
        >
          <div className="topos-agent-chat-input-model-select-model-name">
            {triggerLabel ?? currentExtra?.label ?? t(currentOption?.labelKey ?? 'chatMode.agent', currentOption?.labelFallback ?? 'Agent')}
          </div>
          {isYoloActive ? (
            <div className="topos-agent-chat-mode-select-yolo-badge" title={t('chatMode.yolo', 'YOLO')}>
              <InfinityIcon size={11} />
            </div>
          ) : null}
          <div className="topos-agent-chat-input-model-select-icon">{isOpen ? <ChevronUp size={10} /> : <ChevronDown size={10} />}</div>
        </DropdownMenu.Trigger>

        <YoloDropdownContent
          container={container}
          anchorRef={triggerRef}
          variant="default"
          className={popoverClassName}
          minWidth={220}
          side={side}
          sideOffset={sideOffset}
          align={align}
          alignOffset={alignOffset}
          collisionPadding={8}
          loop
          onPointerDownOutside={(e) => {
            e.stopPropagation()
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            triggerRef.current?.focus({ preventScroll: true })
          }}
        >
          <div
            className="topos-agent-model-select-list topos-agent-chat-mode-select-list topos-agent-scrollbar-autohide"
            role="menu"
            onKeyDown={handleListKeyDown}
          >
            {visibleOptions.map((option) => {
              const isSelected = option.value === mode
              if (showYoloControl && isToolChatMode(option.value)) {
                const toggleMode = option.value
                const toggleEnabled = yoloByMode[toggleMode] ?? false
                return (
                  <div
                    key={option.value}
                    role="menuitemradio"
                    tabIndex={0}
                    aria-checked={isSelected}
                    className="topos-agent-popover-item topos-agent-chat-mode-toggle-card"
                    data-mode={option.value}
                    data-state={isSelected ? 'checked' : 'unchecked'}
                    ref={(element) => {
                      itemRefs.current[option.value] = element
                    }}
                    onClick={() => selectMode(option.value)}
                    onKeyDown={(event) => {
                      // Enter/Space on the nested switch bubbles up here; the
                      // switch must not double as "select this mode".
                      if (event.target !== event.currentTarget) return
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        selectMode(option.value)
                      }
                    }}
                  >
                    <span className="topos-agent-chat-mode-select-item-icon">{option.icon}</span>
                    <span className="topos-agent-chat-mode-select-item-content">
                      <span className="topos-agent-chat-mode-toggle-card-title-row">
                        <span className="topos-agent-chat-mode-select-item-label">{t(option.labelKey, option.labelFallback)}</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={toggleEnabled}
                          data-active={toggleEnabled}
                          ref={(element) => {
                            itemRefs.current[yoloNavKey(toggleMode)] = element
                          }}
                          className="topos-agent-chat-mode-trust-toggle"
                          title={t('chatMode.yoloDesc', 'Auto-approve tool calls for complex tasks')}
                          onClick={(event) => {
                            event.stopPropagation()
                            handleYoloToggle(toggleMode)
                          }}
                        >
                          <span className="topos-agent-chat-mode-trust-toggle-label">{t('chatMode.yolo', 'YOLO')}</span>
                          <span className="topos-agent-chat-mode-trust-toggle-switch" aria-hidden="true">
                            <span className="topos-agent-chat-mode-trust-toggle-thumb" />
                          </span>
                        </button>
                      </span>
                      <span className="topos-agent-chat-mode-select-item-desc">{t(option.descKey, option.descFallback)}</span>
                    </span>
                  </div>
                )
              }

              return (
                <button
                  key={option.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  data-mode={option.value}
                  data-state={isSelected ? 'checked' : 'unchecked'}
                  ref={(element) => {
                    itemRefs.current[option.value] = element
                  }}
                  className="topos-agent-popover-item topos-agent-chat-mode-select-item"
                  onClick={() => selectMode(option.value)}
                >
                  <span className="topos-agent-chat-mode-select-item-icon">{option.icon}</span>
                  <span className="topos-agent-chat-mode-select-item-content">
                    <span className="topos-agent-chat-mode-select-item-label">{t(option.labelKey, option.labelFallback)}</span>
                    <span className="topos-agent-chat-mode-select-item-desc">{t(option.descKey, option.descFallback)}</span>
                  </span>
                </button>
              )
            })}
            {extraModes?.map(({ id, label, description }) => (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={id === mode}
                data-mode={id}
                data-state={id === mode ? 'checked' : 'unchecked'}
                ref={(element) => {
                  itemRefs.current[id] = element
                }}
                className="topos-agent-popover-item topos-agent-chat-mode-select-item"
                onClick={() => {
                  onExtraModeChange?.(id)
                  handleOpenChange(false)
                }}
              >
                <span className="topos-agent-chat-mode-select-item-icon">
                  <Pencil size={16} />
                </span>
                <span className="topos-agent-chat-mode-select-item-content">
                  <span className="topos-agent-chat-mode-select-item-label">{label}</span>
                  {description && <span className="topos-agent-chat-mode-select-item-desc">{description}</span>}
                </span>
              </button>
            ))}
          </div>
        </YoloDropdownContent>
      </DropdownMenu.Root>
    )
  },
)

ChatModeSelect.displayName = 'ChatModeSelect'
