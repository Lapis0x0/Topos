// 实时任务工具卡：终端样式
// 布局：状态条 → Progress（始终展开+自动滚底） → Output → metadata chips
//
// 设计要点：
// - Progress 用 <pre> 容器配合每行 <span class> 渲染，variant 决定行着色
// - metadata 从 progress 文本解析，失败整块隐藏

import { clsx as cx } from 'clsx'
import { Check, Loader2, Square, X } from '../../../platform/icons.tsx'

import { useLanguage } from '../../../contexts/language-context.tsx'
import { ToolCallResponseStatus } from '../../../types/tool-call.types.ts'
import type { ToolCallResponse } from '../../../types/tool-call.types.ts'

type LiveTaskCardProps = {
  response: ToolCallResponse
  /** 用于在 running 状态显示终止按钮 */
  onAbort?: () => void
}

type Truncated = { totalBytes: number; omittedBytes: number }

export function LiveTaskCard({ response, onAbort }: LiveTaskCardProps) {
  const { t } = useLanguage()
  let text = ''
  if (response.status === ToolCallResponseStatus.Success || response.status === ToolCallResponseStatus.Aborted) {
    const output = response.data?.text ?? ''
    const parsed = parseTerminalCommandResponseText(output)
    text = parsed ? [parsed.stderr, parsed.stdout].filter(Boolean).join('\n') : output
  } else if (response.status === ToolCallResponseStatus.Error) {
    text = response.error
  }

  return <TerminalLiveTaskCard text={text} response={response} onAbort={onAbort} t={t} />
}

function parseTerminalCommandResponseText(text: string): { stdout?: string; stderr?: string } | null {
  try {
    const parsed = JSON.parse(text) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }
    const record = parsed as Record<string, unknown>
    const stdout = typeof record.stdout === 'string' ? record.stdout : undefined
    const stderr = typeof record.stderr === 'string' ? record.stderr : undefined
    if (stdout === undefined && stderr === undefined) return null
    return { stdout, stderr }
  } catch {
    return null
  }
}

function TerminalLiveTaskCard({
  text,
  response,
  onAbort,
  t,
}: {
  text: string
  response: ToolCallResponse
  onAbort?: () => void
  t: (key: string, fallback?: string) => string
}) {
  const { status } = response
  const isRunning = status === ToolCallResponseStatus.Running

  return (
    <div className="topos-agent-external-agent-card topos-agent-external-agent-card--compact">
      <div className="topos-agent-external-agent-card-compact-console-wrap">
        <div className="topos-agent-external-agent-card-compact-status">
          {isRunning && onAbort ? (
            <button
              type="button"
              className="topos-agent-external-agent-card-compact-abort-btn"
              onClick={() => void onAbort()}
              title={t('chat.toolCall.abort', 'Abort')}
            >
              <Square size={12} />
            </button>
          ) : (
            <StatusBadge status={status} t={t} />
          )}
        </div>
        {text ? (
          <ConsoleBlock text={text} tone="output" />
        ) : response.status === ToolCallResponseStatus.Aborted && !response.data ? (
          <div className="topos-agent-external-agent-card-no-output">
            {t('chat.liveTask.abortedBeforeOutput', 'Aborted before any output was collected.')}
          </div>
        ) : (
          <ConsoleBlock text="" tone="output" />
        )}
      </div>
      <TruncationNotice response={response} t={t} />
    </div>
  )
}

/**
 * 终端日志块。展示全部高度，超长由外层聊天视图滚动。
 */
function ConsoleBlock({ text, tone = 'progress' }: { text: string; tone?: 'progress' | 'output' }) {
  const lines = text.split('\n')
  return (
    <pre
      className={cx('topos-agent-external-agent-card-console', tone === 'progress' && 'topos-agent-external-agent-card-console--progress')}
    >
      {lines.map((line, i) => (
        <span key={i} className={cx('topos-agent-external-agent-card-line', progressLineClass(line))}>
          {line}
        </span>
      ))}
    </pre>
  )
}

function progressLineClass(line: string): string | undefined {
  if (/\b(error|failed|denied|killed|timeout)\b/i.test(line)) {
    return 'topos-agent-external-agent-card-line--parse-error'
  }
  return undefined
}

function TruncationNotice({ response, t }: { response: ToolCallResponse; t: (key: string, fallback?: string) => string }) {
  let truncated: Truncated | undefined

  if (response.status === ToolCallResponseStatus.Success && response.data.metadata?.truncated) {
    truncated = response.data.metadata.truncated
  } else if (response.status === ToolCallResponseStatus.Aborted && response.data?.metadata?.truncated) {
    truncated = response.data.metadata.truncated
  }

  if (!truncated) return null

  return (
    <div className="topos-agent-external-agent-card-truncation-notice">
      {t('chat.liveTask.truncated', `Output truncated: ${truncated.omittedBytes.toLocaleString()} bytes omitted.`)}
    </div>
  )
}

function StatusBadge({ status, t }: { status: ToolCallResponseStatus; t: (key: string, fallback?: string) => string }) {
  switch (status) {
    case ToolCallResponseStatus.Running:
      return (
        <span className={cx('topos-agent-external-agent-card-badge', 'topos-agent-external-agent-card-badge--running')}>
          <Loader2 size={12} className="topos-agent-spinner" />
          <span>{t('chat.liveTask.statusRunning', 'Running')}</span>
        </span>
      )
    case ToolCallResponseStatus.Success:
      return (
        <span className={cx('topos-agent-external-agent-card-badge', 'topos-agent-external-agent-card-badge--success')}>
          <Check size={12} />
          <span>{t('chat.liveTask.statusDone', 'Done')}</span>
        </span>
      )
    case ToolCallResponseStatus.Aborted:
      return (
        <span className={cx('topos-agent-external-agent-card-badge', 'topos-agent-external-agent-card-badge--aborted')}>
          <X size={12} />
          <span>{t('chat.liveTask.statusAborted', 'Aborted')}</span>
        </span>
      )
    case ToolCallResponseStatus.Error:
      return (
        <span className={cx('topos-agent-external-agent-card-badge', 'topos-agent-external-agent-card-badge--error')}>
          <X size={12} />
          <span>{t('chat.liveTask.statusError', 'Error')}</span>
        </span>
      )
    default:
      return null
  }
}
