import { ChevronDown, CircleAlert } from '../../platform/icons.tsx'
import { memo, useMemo, useState } from 'react'
import { Button } from '@topos/ui'

import { useApp } from '../../contexts/app-context.tsx'
import { useLanguage } from '../../contexts/language-context.tsx'
import { type ProviderErrorCategory, classifyProviderError } from '../../core/llm/providerErrorClassification.ts'
import type { ChatErrorDetail } from '../../types/chat.ts'

const DIAGNOSIS_FALLBACK: Record<Exclude<ProviderErrorCategory, 'unknown'>, string> = {
  auth: 'The API key is invalid. Check it and reconfigure the provider.',
  region: 'The service is unavailable in your region. Configure a proxy or switch to an available provider.',
  model: 'The model does not exist, or you do not have access to it.',
  quota: 'Your account balance is exhausted. Top up or switch to another provider.',
  rateLimit: 'Too many requests in a short time. Wait a moment and retry, or switch to a model with a higher rate limit.',
  contextLength: 'The conversation context is too long. Clear older messages or start a new chat.',
  payload: 'The request is too large. Send fewer files or less text.',
  content: 'The content was blocked by a safety system. Revise it and try again.',
  mcp: 'The MCP server could not be reached. Check whether it is running.',
  stream: 'The response stream was interrupted. Check your network stability or retry.',
  timeout:
    'The model did not respond within the request timeout. For a long context or a slow local model, raise the primary request timeout in settings.',
  network: 'Could not reach the server. Check your network or proxy settings.',
  proxy: 'Proxy or SSL certificate error. Check your proxy and network settings.',
  server: 'The model service is having problems. Try again later.',
  deprecated: 'This model has been retired or deprecated. Switch to another model.',
  knowledge: 'Knowledge base vectorization failed.',
  parse: 'The model returned a malformed response. Retry or switch to another model.',
}

/** What Topos's own agent answers with when the settings are the way on (see `ToposRuntime`). */
const MISSING = ['NO_MODEL', 'NO_KEY'] as const

function MissingModelCard({ code }: { code: (typeof MISSING)[number] }) {
  const { t } = useLanguage()
  const app = useApp()
  return (
    <div className="topos-agent-assistant-error-card" role="alert">
      <div className="topos-agent-assistant-error-card-header">
        <CircleAlert size={14} />
        <span>{t(`chat.errorCard.${code}.title`)}</span>
      </div>
      <div className="topos-agent-assistant-error-card-body">{t(`chat.errorCard.${code}.body`)}</div>
      <div className="topos-agent-assistant-error-card-footer">
        <Button size="sm" onClick={() => app.openSettings('models')}>
          {t('chat.errorCard.openModels')}
        </Button>
      </div>
    </div>
  )
}

const AssistantErrorCard = memo(function AssistantErrorCard({
  errorMessage,
  errorDetail,
}: {
  errorMessage: string
  errorDetail?: ChatErrorDetail
}) {
  const { t } = useLanguage()
  const [showDetails, setShowDetails] = useState(false)

  const missing = MISSING.find((code) => errorMessage.startsWith(code))
  const category = useMemo(
    () =>
      classifyProviderError({
        message: errorMessage,
        status: errorDetail?.status,
        responseBody: errorDetail?.responseBody,
      }),
    [errorMessage, errorDetail?.status, errorDetail?.responseBody],
  )
  const responseBody = errorDetail?.responseBody
  const headline =
    category === 'unknown'
      ? t('chat.errorCard.title', '本次回复生成失败')
      : t(`chat.errorCard.diagnosis.${category}`, DIAGNOSIS_FALLBACK[category])

  if (missing) return <MissingModelCard code={missing} />
  return (
    <div className="topos-agent-assistant-error-card" role="alert">
      <div className="topos-agent-assistant-error-card-header">
        <CircleAlert size={14} />
        <span>{headline}</span>
      </div>
      <div className="topos-agent-assistant-error-card-body">{errorMessage}</div>
      {responseBody && (
        <div className="topos-agent-assistant-error-card-footer">
          <button
            type="button"
            className="topos-agent-assistant-error-card-details-toggle"
            aria-expanded={showDetails}
            onClick={() => setShowDetails((visible) => !visible)}
          >
            <span>
              {showDetails ? t('chat.errorCard.hideDetails', 'Hide error details') : t('chat.errorCard.viewDetails', 'View error details')}
            </span>
            <ChevronDown size={13} className={showDetails ? 'topos-agent-is-open' : ''} />
          </button>
        </div>
      )}
      {showDetails && responseBody && <pre className="topos-agent-assistant-error-card-details">{responseBody}</pre>}
    </div>
  )
})

export default AssistantErrorCard
