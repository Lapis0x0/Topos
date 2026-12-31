import { useMemo } from 'react'

import { type AssistantToolMessageGroup } from '../../types/chat.ts'
import { type ResponseUsage } from '../../types/llm/response.ts'
import { sumResponseUsages } from '../../utils/chat/llmUsage.ts'

export type LLMRequestEntry = {
  // 1-based, dense across billable (usage-bearing) calls — duration-only
  // assistants are skipped, so the index never has gaps.
  index: number
  messageId: string
  usage: ResponseUsage
  durationMs: number | null
}

export type LLMResponseInfo = {
  // Last-call semantics — what the user-visible final round-trip cost was.
  // The inline bar always renders these values; tooltip's "current" block too.
  // usage/durationMs are both bound to the same last-with-usage call,
  // so derived values like tok/s in the UI stay consistent.
  usage: ResponseUsage | null
  durationMs: number | null

  // Aggregate across every billable (usage-bearing) call in this group.
  // Populated only when there are >= 2 such calls; otherwise null.
  // Any field is null if it can't be computed cleanly (missing duration on
  // any counted call) — better than
  // silently displaying a number that under-counts.
  totalUsage: ResponseUsage | null
  totalDurationMs: number | null
  requestCount: number

  // Per-billable-call breakdown for the "Show breakdown" surface. Always
  // populated (empty array when no billable calls). Each entry binds its
  // usage/durationMs to a single assistant message.
  requests: LLMRequestEntry[]
}

export function collectLLMResponseInfo(messages: AssistantToolMessageGroup): LLMResponseInfo {
  const calls: LLMRequestEntry[] = []

  for (const message of messages) {
    if (message.role !== 'assistant') {
      continue
    }

    const usage = message.metadata?.usage
    if (!usage) {
      continue
    }

    const durationMs = typeof message.metadata?.durationMs === 'number' ? message.metadata.durationMs : null

    calls.push({
      index: calls.length + 1,
      messageId: message.id,
      usage,
      durationMs,
    })
  }

  const lastCall = calls.length > 0 ? calls[calls.length - 1] : null

  // Top-level reflects the last billable call only — usage/duration are
  // pulled from the same entry, so the inline bar's tok/s stays coherent.
  const usage = lastCall?.usage ?? null
  const durationMs = lastCall?.durationMs ?? null
  const hasMultipleRequests = calls.length >= 2
  const totalUsage = hasMultipleRequests ? sumResponseUsages(calls.map((call) => call.usage)) : null

  let totalDurationMs: number | null = null
  if (hasMultipleRequests) {
    let runningDuration = 0
    let anyMissing = false
    for (const call of calls) {
      if (call.durationMs === null) {
        anyMissing = true
        break
      }
      runningDuration += call.durationMs
    }
    totalDurationMs = anyMissing ? null : runningDuration
  }

  return {
    usage,
    durationMs,
    totalUsage,
    totalDurationMs,
    requestCount: calls.length,
    requests: calls,
  }
}

export function useLLMResponseInfo(messages: AssistantToolMessageGroup): LLMResponseInfo {
  return useMemo(() => collectLLMResponseInfo(messages), [messages])
}
