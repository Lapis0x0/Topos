import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Brain, ChevronDown, ChevronUp } from '../../../platform/icons.tsx'
import { forwardRef, useCallback, useEffect, useRef, useState } from 'react'

import { useLanguage } from '../../../contexts/language-context.tsx'
import { REASONING_LEVELS, type ReasoningLevel } from '../../../types/reasoning.ts'
import { getNodeWindow } from '../../../utils/dom/window-context.ts'
import { YoloDropdownContent } from '../../common/popover/index.ts'
import { ReasoningPanel } from '../../common/ReasoningPanel.tsx'
import { REASONING_OPTIONS } from '../../common/ReasoningSegmented.tsx'

export type { ReasoningLevel } from '../../../types/reasoning.ts'

export const ReasoningSelect = forwardRef<
  HTMLButtonElement,
  {
    value: ReasoningLevel
    onChange: (level: ReasoningLevel) => void
    onMenuOpenChange?: (isOpen: boolean) => void
    container?: HTMLElement
    side?: 'top' | 'bottom' | 'left' | 'right'
    sideOffset?: number
    align?: 'start' | 'center' | 'end'
    alignOffset?: number
    levels?: readonly ReasoningLevel[]
    disabled?: boolean
  }
>(
  (
    {
      value,
      onChange,
      onMenuOpenChange,
      container,
      side = 'top',
      sideOffset = 4,
      align = 'center',
      alignOffset = 0,
      levels,
      disabled = false,
    },
    ref,
  ) => {
    const { t } = useLanguage()
    const [isOpen, setIsOpen] = useState(false)
    const triggerRef = useRef<HTMLButtonElement | null>(null)
    const shouldFocusSegmentOnOpenRef = useRef(false)
    const segmentRefs = useRef<Record<ReasoningLevel, HTMLButtonElement | null>>(
      Object.fromEntries(REASONING_LEVELS.map((level) => [level, null])) as Record<ReasoningLevel, HTMLButtonElement | null>,
    )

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

    const options = levels ? REASONING_OPTIONS.filter((option) => levels.includes(option.value)) : REASONING_OPTIONS
    const safeValue = options.some((opt) => opt.value === value) ? value : (options[0]?.value ?? 'auto')
    const currentOption = options.find((opt) => opt.value === safeValue) ?? options[0] ?? REASONING_OPTIONS[0]

    const focusSelectedSegment = useCallback(() => {
      const target = segmentRefs.current[safeValue]
      if (!target) return
      target.focus({ preventScroll: true })
    }, [safeValue])

    useEffect(() => {
      if (!isOpen || !shouldFocusSegmentOnOpenRef.current) return
      const ownerWindow = getNodeWindow(triggerRef.current)
      const rafId = ownerWindow.requestAnimationFrame(() => {
        shouldFocusSegmentOnOpenRef.current = false
        focusSelectedSegment()
      })
      return () => ownerWindow.cancelAnimationFrame(rafId)
    }, [isOpen, focusSelectedSegment])

    const handleOpenChange = (open: boolean) => {
      if (!open) shouldFocusSegmentOnOpenRef.current = false
      setIsOpen(open)
      onMenuOpenChange?.(open)
    }

    const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (!isOpen) {
          event.preventDefault()
          shouldFocusSegmentOnOpenRef.current = true
          setIsOpen(true)
          return
        }
        event.preventDefault()
        focusSelectedSegment()
        return
      }

      if (isOpen && event.key === 'Escape') {
        event.preventDefault()
        handleOpenChange(false)
      }

      if (event.key === 'Enter' || event.key === ' ') {
        shouldFocusSegmentOnOpenRef.current = true
      }
    }

    const currentLabel = t(currentOption.labelKey, currentOption.labelFallback)

    return (
      <DropdownMenu.Root open={isOpen} onOpenChange={handleOpenChange}>
        <DropdownMenu.Trigger
          ref={setTriggerRef}
          className="topos-agent-chat-input-model-select topos-agent-reasoning-select"
          onKeyDown={handleTriggerKeyDown}
          onPointerDown={() => {
            shouldFocusSegmentOnOpenRef.current = false
          }}
          disabled={disabled}
        >
          <div className="topos-agent-reasoning-select-icon">
            <Brain size={14} />
          </div>
          <div className="topos-agent-chat-input-model-select-label topos-agent-chat-input-model-select-model-name">{currentLabel}</div>
          <div className="topos-agent-chat-input-model-select-icon">{isOpen ? <ChevronUp size={10} /> : <ChevronDown size={10} />}</div>
        </DropdownMenu.Trigger>

        <YoloDropdownContent
          container={container}
          anchorRef={triggerRef}
          variant="default"
          minWidth={280}
          maxWidth={280}
          maxHeight={220}
          className="topos-agent-reasoning-popover"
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
          <ReasoningPanel value={safeValue} onChange={onChange} segmentRefs={segmentRefs} levels={levels} />
        </YoloDropdownContent>
      </DropdownMenu.Root>
    )
  },
)

ReasoningSelect.displayName = 'ReasoningSelect'
