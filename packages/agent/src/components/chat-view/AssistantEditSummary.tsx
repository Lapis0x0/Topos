import { type ReactElement, memo } from 'react'

import { useLanguage } from '../../contexts/language-context.tsx'
import type { GroupEditSummary, GroupEditSummaryPathItem } from '../../utils/chat/editSummary.ts'

const formatDelta = (value: number, sign: '+' | '-') => {
  return `${sign}${value}`
}

export const renderDeltaPair = (addedLines: number, removedLines: number) => {
  const items: Array<ReactElement> = []

  if (addedLines > 0) {
    items.push(
      <span key="added" className="topos-agent-agent-edit-summary-added">
        {formatDelta(addedLines, '+')}
      </span>,
    )
  }

  if (removedLines > 0) {
    items.push(
      <span key="removed" className="topos-agent-agent-edit-summary-removed">
        {formatDelta(removedLines, '-')}
      </span>,
    )
  }

  if (items.length > 0) {
    return items
  }

  return [
    <span key="zero" className="topos-agent-agent-edit-summary-neutral">
      0
    </span>,
  ]
}

const getOperationLabelKey = (operation: GroupEditSummaryPathItem['operation']) => {
  switch (operation) {
    case 'create':
      return 'chat.editSummary.operationCreate'
    case 'delete':
      return 'chat.editSummary.operationDelete'
    default:
      return null
  }
}

const AssistantEditSummary = memo(function AssistantEditSummary({
  summary,
  onOpenFile,
}: {
  summary: GroupEditSummary
  onOpenFile: (file: GroupEditSummaryPathItem) => void
}) {
  const { t } = useLanguage()
  return (
    <div className="topos-agent-agent-edit-summary">
      <div className="topos-agent-agent-edit-summary-header">
        <div className="topos-agent-agent-edit-summary-totals">
          <span>{t('chat.editSummary.filesChanged', '{count} file(s) changed').replace('{count}', String(summary.totalFiles))}</span>
          {summary.totalLineStatsAvailable ? renderDeltaPair(summary.totalAddedLines, summary.totalRemovedLines) : null}
        </div>
      </div>
      <div className="topos-agent-agent-edit-summary-list">
        {summary.files.map((file) => (
          <div key={file.path} className="topos-agent-agent-edit-summary-item">
            <button type="button" className="topos-agent-agent-edit-summary-path" onClick={() => onOpenFile(file)} title={file.path}>
              {getOperationLabelKey(file.operation) ? (
                <span className={`topos-agent-agent-edit-summary-badge topos-agent-agent-edit-summary-badge--${file.operation}`}>
                  {t(getOperationLabelKey(file.operation) ?? '', file.operation === 'create' ? 'Created' : 'Deleted')}
                </span>
              ) : null}
              <span className="topos-agent-agent-edit-summary-path-text">{file.path}</span>
            </button>
            <div className="topos-agent-agent-edit-summary-item-trailing">
              {file.lineStatsAvailable ? (
                <div className="topos-agent-agent-edit-summary-deltas">{renderDeltaPair(file.addedLines, file.removedLines)}</div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
})

export default AssistantEditSummary
