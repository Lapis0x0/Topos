export const REASONING_LEVELS = ['off', 'auto', 'low', 'medium', 'high', 'xhigh', 'max'] as const

export type ReasoningLevel = (typeof REASONING_LEVELS)[number]

export const REASONING_META: Record<ReasoningLevel, { effort: string; budget: number }> = {
  off: { effort: 'none', budget: 0 },
  auto: { effort: 'auto', budget: -1 },
  low: { effort: 'low', budget: 4096 },
  medium: { effort: 'medium', budget: 8192 },
  high: { effort: 'high', budget: 16384 },
  xhigh: { effort: 'xhigh', budget: 32768 },
  max: { effort: 'max', budget: 65536 },
}

export const isReasoningEnabledLevel = (level: ReasoningLevel): boolean => level !== 'off'

export function isReasoningLevelString(value: string): value is ReasoningLevel {
  return (REASONING_LEVELS as readonly string[]).includes(value)
}
