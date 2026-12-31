import { useEffect, useRef, useState } from 'react'

import { useLanguage } from '../../contexts/language-context.tsx'
import { type ReasoningLevel } from '../../types/reasoning.ts'

import { REASONING_OPTIONS, ReasoningSegmented } from './ReasoningSegmented.tsx'

type ReasoningPanelProps = {
  value: ReasoningLevel
  onChange: (level: ReasoningLevel) => void
  levels?: readonly ReasoningLevel[]
  /**
   * Optional refs map for the segmented buttons. Used by `ReasoningSelect`'s
   * popover to drive focus on open. Inline callers can omit it.
   */
  segmentRefs?: React.MutableRefObject<Record<ReasoningLevel, HTMLButtonElement | null>>
}

/**
 * Self-contained reasoning picker: compact title row + effort slider. Used
 * inline in the Sparkle sidebar and wrapped inside `ReasoningSelect`'s popover.
 */
export function ReasoningPanel({ value, onChange, segmentRefs, levels }: ReasoningPanelProps) {
  const { t } = useLanguage()
  const options = levels ? REASONING_OPTIONS.filter((option) => levels.includes(option.value)) : REASONING_OPTIONS

  const safeValue = options.some((opt) => opt.value === value) ? value : (options[0]?.value ?? 'auto')
  const [draftValue, setDraftValue] = useState<ReasoningLevel>(safeValue)
  const previousDraftValueRef = useRef<ReasoningLevel>(safeValue)

  useEffect(() => {
    setDraftValue(safeValue)
  }, [safeValue])

  const safeDraftValue = options.some((opt) => opt.value === draftValue) ? draftValue : safeValue
  const currentIndex = options.findIndex((opt) => opt.value === safeDraftValue)
  const previousIndex = options.findIndex((opt) => opt.value === previousDraftValueRef.current)
  const currentMotionClass =
    currentIndex >= previousIndex
      ? 'topos-agent-reasoning-popover-header-current--up'
      : 'topos-agent-reasoning-popover-header-current--down'
  const currentOption = options.find((opt) => opt.value === safeDraftValue) ?? options[0] ?? REASONING_OPTIONS[0]
  const currentLabel = t(currentOption.labelKey, currentOption.labelFallback)

  useEffect(() => {
    previousDraftValueRef.current = safeDraftValue
  }, [safeDraftValue])

  return (
    <div className="topos-agent-reasoning-panel">
      <div className="topos-agent-reasoning-popover-header">
        <span className="topos-agent-reasoning-popover-header-title">{t('reasoning.effort', 'Effort')}</span>
        <span
          key={safeDraftValue}
          className={`topos-agent-reasoning-popover-header-current ${currentMotionClass}${
            safeDraftValue === 'max' ? ' topos-agent-is-max' : ''
          }`}
        >
          {currentLabel}
        </span>
      </div>

      <div className="topos-agent-reasoning-popover-scale-labels">
        <span>{t('reasoning.faster', 'Faster')}</span>
        <span>{t('reasoning.smarter', 'Smarter')}</span>
      </div>

      <ReasoningSegmented
        value={safeDraftValue}
        onPreviewChange={setDraftValue}
        onPreviewCancel={() => setDraftValue(safeValue)}
        onChange={(level) => {
          setDraftValue(level)
          onChange(level)
        }}
        segmentRefs={segmentRefs}
        levels={levels}
      />
    </div>
  )
}
