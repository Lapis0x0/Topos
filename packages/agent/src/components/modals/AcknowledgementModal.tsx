import type { App } from '../../platform/app.ts'
import { useState } from 'react'

type AcknowledgementModalOptions = {
  title: string
  messages: readonly string[]
  items?: readonly string[]
  checkboxLabel?: string
  confirmText: string
  cancelText: string
  confirmTone?: 'cta' | 'warning'
  centered?: boolean
  onConfirm: () => void
  onDismiss?: () => void
}

type AcknowledgementModalProps = Omit<AcknowledgementModalOptions, 'title' | 'centered' | 'onDismiss'>

/** Ask the person to read something and agree to it. */
export function openAcknowledgement(app: App, options: AcknowledgementModalOptions): void {
  let confirmed = false
  app.modals.show({
    title: options.title,
    className: options.centered ? 'topos-agent-acknowledgement-modal--centered' : undefined,
    render: (close) => (
      <AcknowledgementModalComponent
        {...options}
        onConfirm={() => {
          confirmed = true
          options.onConfirm()
        }}
        onClose={close}
      />
    ),
    onClose: () => {
      if (!confirmed) options.onDismiss?.()
    },
  })
}

function AcknowledgementModalComponent({
  messages,
  items,
  checkboxLabel,
  confirmText,
  cancelText,
  confirmTone = 'cta',
  onConfirm,
  onClose,
}: AcknowledgementModalProps & { onClose: () => void }) {
  const [confirmed, setConfirmed] = useState(false)

  const renderItem = (item: string) => {
    const matched = item.match(/^([^:：]+)([:：]\s*)(.+)$/)
    if (!matched) return item

    return (
      <>
        <strong className="topos-agent-acknowledgement-modal-item-title">{`${matched[1]}${matched[2]}`}</strong>
        <span>{matched[3]}</span>
      </>
    )
  }

  return (
    <div className="topos-agent-acknowledgement-modal">
      <div className="topos-agent-acknowledgement-modal-messages">
        {messages.map((message, index) => (
          <p key={`${index}-${message}`}>{message}</p>
        ))}
      </div>
      {items?.length ? (
        <ol className="topos-agent-acknowledgement-modal-list">
          {items.map((item, index) => (
            <li key={`${index}-${item}`}>{renderItem(item)}</li>
          ))}
        </ol>
      ) : null}
      {checkboxLabel ? (
        <label className="topos-agent-acknowledgement-modal-checkbox">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => {
              setConfirmed(event.target.checked)
            }}
          />
          <span>{checkboxLabel}</span>
        </label>
      ) : null}
      <div className="topos-agent-acknowledgement-modal-actions">
        <button
          type="button"
          className={`topos-agent-button ${confirmTone === 'warning' ? 'topos-agent-is-danger' : 'topos-agent-is-primary'} topos-agent-acknowledgement-modal-confirm`}
          disabled={Boolean(checkboxLabel) && !confirmed}
          onClick={() => {
            if (checkboxLabel && !confirmed) return
            try {
              onConfirm()
            } finally {
              onClose()
            }
          }}
        >
          {confirmText}
        </button>
        <button type="button" className="topos-agent-button" onClick={onClose}>
          {cancelText}
        </button>
      </div>
    </div>
  )
}
