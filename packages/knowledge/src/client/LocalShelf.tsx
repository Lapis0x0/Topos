import { useState } from 'react'
import { Button, IconButton, SegmentedControl, Select, TextField } from '@topos/ui'
import {
  DEFAULT_LOCAL_EMBEDDING_ENDPOINT,
  HF_MIRROR_LOCAL_EMBEDDING_ENDPOINT,
  LOCAL_EMBEDDING_CATALOG,
  LOCAL_EMBEDDING_PROVIDER,
  type LocalEmbeddingCatalogEntry,
} from '../domain/catalog.ts'
import { formatBytes, percentOf } from './format.ts'
import { useKnowledge, type Knowledge } from './service.ts'

const CUSTOM = 'custom'
/** How long a delete waits for its second click. */
const CONFIRM_MS = 3000

/** The models that run on this machine: downloaded, chosen and removed here. */
export function LocalShelf({ knowledge }: { knowledge: Knowledge }) {
  const { t, settings, state } = useKnowledge(knowledge)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const device = settings.localDevice

  const remove = (entry: LocalEmbeddingCatalogEntry) => {
    if (confirming !== entry.id) {
      setConfirming(entry.id)
      setTimeout(() => setConfirming((current) => (current === entry.id ? null : current)), CONFIRM_MS)
      return
    }
    setConfirming(null)
    void knowledge.api.removeModel(entry.id)
  }

  return (
    <>
      <div className="topos-knowledge-shelf-group">
        <strong>{t('local.group')}</strong>
        <span>{t('local.groupDesc')}</span>
        <SegmentedControl
          label={t('local.device')}
          value={device}
          options={[
            { value: 'cpu', label: t('local.cpu') },
            { value: 'gpu', label: t('local.gpu') },
          ]}
          onChange={(localDevice) => void knowledge.update({ localDevice })}
        />
      </div>
      {LOCAL_EMBEDDING_CATALOG.filter((entry) => entry.devices.includes(device)).map((entry) => {
        const model = state?.localModels[entry.id] ?? { status: 'not-installed' as const }
        const current = settings.embedding?.provider === LOCAL_EMBEDDING_PROVIDER && settings.embedding.model === entry.id
        return (
          <div key={entry.id} className="topos-knowledge-model" data-current={current || undefined} data-model={entry.id}>
            <div className="topos-knowledge-model-main">
              <div className="topos-knowledge-model-name">
                <a href={`https://huggingface.co/${entry.hfRepo}`} target="_blank" rel="noopener noreferrer">
                  {entry.hfRepo}
                </a>
                {entry.languages.map((code) => (
                  <span key={code} className="topos-badge">
                    {t(`local.lang.${code as 'en'}`)}
                  </span>
                ))}
                <span className="topos-badge">{entry.dtype === 'fp16' ? 'FP16' : 'INT8'}</span>
              </div>
              <div className="topos-knowledge-model-meta">
                {model.status === 'downloading' ? (
                  <>
                    <span
                      role="progressbar"
                      aria-label={entry.hfRepo}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percentOf(model.receivedBytes, model.totalBytes)}
                      className="topos-knowledge-progress"
                    >
                      <span style={{ transform: `scaleX(${percentOf(model.receivedBytes, model.totalBytes) / 100})` }} />
                    </span>
                    {t(model.part === 'engine' ? 'local.downloadingEngine' : 'local.downloading', {
                      percent: percentOf(model.receivedBytes, model.totalBytes),
                      received: formatBytes(model.receivedBytes),
                      total: formatBytes(model.totalBytes),
                    })}
                  </>
                ) : (
                  <span>
                    {t('local.meta', { dimension: entry.dimension, size: formatBytes(entry.totalBytes) })}
                    {model.status === 'ready' && ` · ${t('local.ready')}`}
                  </span>
                )}
                {model.status === 'failed' && <span className="topos-knowledge-error">{t('local.failed', { error: model.error })}</span>}
                <button
                  type="button"
                  className="topos-knowledge-link"
                  aria-expanded={expanded === entry.id}
                  onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}
                >
                  {t('local.source')}
                </button>
              </div>
              {expanded === entry.id && (
                <dl className="topos-knowledge-source">
                  <dt>{t('local.repo')}</dt>
                  <dd>{entry.hfRepo}</dd>
                  <dt>{t('local.revision')}</dt>
                  <dd>{entry.revision}</dd>
                  <dt>{t('local.files')}</dt>
                  <dd>
                    {entry.files.map((file) => (
                      <div key={file.path}>
                        {file.path} · {formatBytes(file.byteSize)} · {file.sha256}
                      </div>
                    ))}
                  </dd>
                </dl>
              )}
            </div>
            <div className="topos-knowledge-model-side">
              {model.status === 'not-installed' && (
                <Button size="sm" onClick={() => void knowledge.api.download(entry.id)}>
                  {t('local.download')}
                </Button>
              )}
              {model.status === 'downloading' && (
                <Button size="sm" variant="ghost" onClick={() => void knowledge.api.cancelDownload(entry.id)}>
                  {t('cancel')}
                </Button>
              )}
              {model.status === 'failed' && (
                <Button size="sm" onClick={() => void knowledge.api.download(entry.id)}>
                  {t('local.retry')}
                </Button>
              )}
              {model.status === 'ready' &&
                (current ? (
                  <span className="topos-badge">{t('current')}</span>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void knowledge.update({ embedding: { provider: LOCAL_EMBEDDING_PROVIDER, model: entry.id } })}
                  >
                    {t('setAsCurrent')}
                  </Button>
                ))}
              {(model.status === 'ready' || model.status === 'failed') &&
                (confirming === entry.id ? (
                  <Button size="sm" variant="danger" onClick={() => remove(entry)}>
                    {t('local.confirmDelete')}
                  </Button>
                ) : (
                  <IconButton size="sm" icon="trash" label={t('local.delete')} onClick={() => remove(entry)} />
                ))}
            </div>
          </div>
        )
      })}
      <Endpoint knowledge={knowledge} key={settings.localEndpoint} />
    </>
  )
}

function Endpoint({ knowledge }: { knowledge: Knowledge }) {
  const { t, settings } = useKnowledge(knowledge)
  const { localEndpoint } = settings
  const preset = localEndpoint === DEFAULT_LOCAL_EMBEDDING_ENDPOINT || localEndpoint === HF_MIRROR_LOCAL_EMBEDDING_ENDPOINT
  const [custom, setCustom] = useState(!preset)
  const [draft, setDraft] = useState(preset ? '' : localEndpoint)
  const [error, setError] = useState<string>()

  const commit = () => {
    const url = draft.trim().replace(/\/+$/, '')
    if (!/^https?:\/\/\S+$/.test(url)) return setError(t('local.customInvalid'))
    void knowledge.update({ localEndpoint: url })
  }

  return (
    <div className="topos-knowledge-endpoint">
      <div className="topos-knowledge-model-name">
        {t('local.endpoint')}
        <Select
          label={t('local.endpoint')}
          value={custom ? CUSTOM : localEndpoint}
          options={[
            { value: DEFAULT_LOCAL_EMBEDDING_ENDPOINT, label: 'huggingface.co' },
            { value: HF_MIRROR_LOCAL_EMBEDDING_ENDPOINT, label: 'hf-mirror.com' },
            { value: CUSTOM, label: t('local.custom') },
          ]}
          onChange={(value) => {
            setCustom(value === CUSTOM)
            setError(undefined)
            if (value !== CUSTOM) void knowledge.update({ localEndpoint: value })
          }}
        />
      </div>
      {custom && (
        <TextField
          label={t('local.custom')}
          showLabel={false}
          placeholder={t('local.customPlaceholder')}
          value={draft}
          error={error}
          onChange={(value) => {
            setDraft(value)
            setError(undefined)
          }}
          onBlur={commit}
          onKeyDown={(event) => event.key === 'Enter' && commit()}
        />
      )}
    </div>
  )
}
