import { ArrowUp, Square } from '../../../platform/icons.tsx'

import { useLanguage } from '../../../contexts/language-context.tsx'

type SubmitButtonProps = {
  onClick: () => void
  /**
   * True while a conversation run is in flight. With an empty input the button
   * stops the run; with text in it it stays a send button, which waits for the
   * run to end.
   */
  isGenerating?: boolean
  onAbort?: () => void
  /**
   * True when the input is empty. While idle this disables the send button;
   * while generating this is what makes the button render as a stop button
   * instead of a queueing-send button.
   */
  disabled?: boolean
}

export function SubmitButton({ onClick, isGenerating = false, onAbort, disabled = false }: SubmitButtonProps) {
  const { t } = useLanguage()
  const sendLabel = t('chat.sendMessage', 'Chat')
  const blockedLabel = t('chat.queueMessage.blockedActiveTooltip', '当前工具调用完成后才能继续发送')
  const stopLabel = t('chat.stopGeneration', 'Stop generation')

  if (isGenerating && disabled) {
    return (
      <button
        type="button"
        className="topos-agent-icon-button topos-agent-chat-user-input-submit-button-circle topos-agent-is-stop"
        onClick={() => onAbort?.()}
        aria-label={stopLabel}
      >
        <Square size={12} fill="currentColor" strokeWidth={0} />
      </button>
    )
  }

  const label = isGenerating ? blockedLabel : sendLabel
  return (
    <button
      type="button"
      className="topos-agent-icon-button topos-agent-chat-user-input-submit-button-circle"
      disabled={!isGenerating && disabled}
      onClick={() => {
        if (!isGenerating && disabled) return
        onClick()
      }}
      aria-label={label}
    >
      <ArrowUp size={16} strokeWidth={2.5} />
    </button>
  )
}
