import * as Popover from '@radix-ui/react-popover'
import { useCallback, useRef, useState } from 'react'

import { useLanguage } from '../../contexts/language-context.tsx'
import type { CliContextUsageCategory } from '../../core/cli-runtime/types.ts'
import { formatTokenCount } from '../../utils/llm/formatTokenCount.ts'
import { YoloPopoverContent } from '../common/popover/index.ts'

import ContextUsageRing from './ContextUsageRing.tsx'

type BucketKey = CliContextUsageCategory['bucket']

const BUCKET_CLASS: Record<BucketKey, string> = {
  system: 'topos-agent-context-breakdown-swatch--system',
  tools: 'topos-agent-context-breakdown-swatch--tools',
  rules: 'topos-agent-context-breakdown-swatch--rules',
  skills: 'topos-agent-context-breakdown-swatch--skills',
  memory: 'topos-agent-context-breakdown-swatch--memory',
  conversation: 'topos-agent-context-breakdown-swatch--conversation',
  reasoning: 'topos-agent-context-breakdown-swatch--reasoning',
}

// Minimum visual width (as percent of bar) for any non-zero segment, so tiny
// buckets stay visible. Affects bar visuals only — list numbers stay truthful.
const MIN_BAR_PERCENT = 0.6

/** 对话顶部栏显示的上下文占用 */
export type ChatContextUsage = {
  promptTokens: number
  maxContextTokens: number | null
  cacheHitRate?: number
  label: string
  /** Provider-reported categories (Claude getContextUsage). */
  categories?: readonly CliContextUsageCategory[]
}

export default function ContextUsagePopover({ promptTokens, maxContextTokens, cacheHitRate, label, categories = [] }: ChatContextUsage) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const showRemoteBreakdown = categories.length > 0

  const triggerRef = useRef<HTMLButtonElement>(null)
  const handleOpenChange = useCallback((next: boolean) => {
    setOpen(next)
  }, [])

  const hasMax = typeof maxContextTokens === 'number' && maxContextTokens > 0 && Number.isFinite(maxContextTokens)
  const ratio = hasMax ? Math.min(1, Math.max(0, promptTokens / maxContextTokens)) : null
  const percentLabel = ratio === null ? null : `${Math.round(ratio * 100)}%`
  const cacheHitPercentLabel =
    typeof cacheHitRate === 'number' && Number.isFinite(cacheHitRate)
      ? `${Math.round(Math.min(1, Math.max(0, cacheHitRate)) * 100)}%`
      : null
  const breakdownBarAriaLabel = t('chat.contextBreakdown.breakdownBarAriaLabel', 'Context breakdown')
  const usageBarAriaLabel = t('chat.contextBreakdown.usageBarAriaLabel', 'Context usage')

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger asChild>
        <ContextUsageRing ref={triggerRef} promptTokens={promptTokens} maxContextTokens={maxContextTokens} label={label} />
      </Popover.Trigger>
      <YoloPopoverContent
        anchorRef={triggerRef}
        variant="default"
        side="bottom"
        align="end"
        sideOffset={8}
        collisionPadding={8}
        className="topos-agent-context-breakdown-popover"
        onOpenAutoFocus={(event) => {
          // Don't steal focus from the composer.
          event.preventDefault()
        }}
      >
        <div className="topos-agent-context-breakdown">
          <div className="topos-agent-context-breakdown-header">
            <div className="topos-agent-context-breakdown-title">{t('chat.contextBreakdown.title', 'Context')}</div>
            <div className="topos-agent-context-breakdown-summary">
              <div className="topos-agent-context-breakdown-metrics">
                {percentLabel ? (
                  <span className="topos-agent-context-breakdown-percent">
                    {t('chat.contextBreakdown.fullLabel', '{{percent}} Full').replace('{{percent}}', percentLabel)}
                  </span>
                ) : null}
                {cacheHitPercentLabel ? (
                  <span className="topos-agent-context-breakdown-cache-hit">
                    {t('chat.contextBreakdown.cacheHitLabel', 'Previous turn cache hit {{percent}}').replace(
                      '{{percent}}',
                      cacheHitPercentLabel,
                    )}
                  </span>
                ) : null}
              </div>
              <span className="topos-agent-context-breakdown-totals">
                {hasMax
                  ? `~${formatTokenCount(promptTokens)} / ${formatTokenCount(maxContextTokens)}`
                  : `~${formatTokenCount(promptTokens)}`}{' '}
                <span className="topos-agent-context-breakdown-totals-suffix">{t('chat.contextBreakdown.tokensSuffix', 'Tokens')}</span>
              </span>
            </div>
          </div>
          {showRemoteBreakdown ? (
            <>
              <RemoteCategoriesBar
                categories={categories}
                maxContextTokens={maxContextTokens}
                promptTokens={promptTokens}
                ariaLabel={breakdownBarAriaLabel}
              />
              <RemoteCategoriesList categories={categories} />
            </>
          ) : (
            <UsageBar promptTokens={promptTokens} ratio={ratio} ariaLabel={usageBarAriaLabel} />
          )}
        </div>
      </YoloPopoverContent>
    </Popover.Root>
  )
}

function RemoteCategoriesBar({
  categories,
  maxContextTokens,
  promptTokens,
  ariaLabel,
}: {
  categories: readonly CliContextUsageCategory[]
  maxContextTokens: number | null
  promptTokens: number
  ariaLabel: string
}) {
  const hasMax = typeof maxContextTokens === 'number' && maxContextTokens > 0 && Number.isFinite(maxContextTokens)
  const max = hasMax
    ? maxContextTokens
    : Math.max(
        1,
        promptTokens,
        categories.reduce((sum, category) => sum + category.tokens, 0),
      )
  const segments = categories.filter((category) => category.tokens > 0)

  return (
    <div className="topos-agent-context-breakdown-bar" role="img" aria-label={ariaLabel}>
      {segments.map((segment, index) => {
        const pct = (segment.tokens / max) * 100
        const widthPct = Math.max(pct, MIN_BAR_PERCENT)
        return (
          <span
            key={`${segment.name}-${index}`}
            className={`topos-agent-context-breakdown-bar-segment ${BUCKET_CLASS[segment.bucket]}`}
            style={{ width: `${widthPct}%` }}
          />
        )
      })}
    </div>
  )
}

function RemoteCategoriesList({ categories }: { categories: readonly CliContextUsageCategory[] }) {
  return (
    <ul className="topos-agent-context-breakdown-list">
      {categories.map((category, index) => (
        <li key={`${category.name}-${index}`} className="topos-agent-context-breakdown-list-item" data-bucket={category.bucket}>
          <span className={`topos-agent-context-breakdown-swatch ${BUCKET_CLASS[category.bucket]}`} aria-hidden="true" />
          <span className="topos-agent-context-breakdown-list-label">{category.name}</span>
          <span className="topos-agent-context-breakdown-list-tokens">{formatTokenCount(category.tokens)}</span>
        </li>
      ))}
    </ul>
  )
}

function UsageBar({ promptTokens, ratio, ariaLabel }: { promptTokens: number; ratio: number | null; ariaLabel: string }) {
  const tone = ratio === null ? 'normal' : ratio >= 0.9 ? 'danger' : ratio >= 0.7 ? 'warning' : 'normal'
  // Without a known max, show a modest filled stub so the track still reads
  // as a usage bar rather than an empty strip.
  const widthPct = ratio === null ? (promptTokens > 0 ? 8 : 0) : Math.min(100, Math.max(ratio > 0 ? MIN_BAR_PERCENT : 0, ratio * 100))

  return (
    <div className="topos-agent-context-breakdown-bar" role="img" aria-label={ariaLabel} data-tone={tone}>
      {widthPct > 0 ? <span className="topos-agent-context-breakdown-bar-fill" style={{ width: `${widthPct}%` }} /> : null}
    </div>
  )
}
