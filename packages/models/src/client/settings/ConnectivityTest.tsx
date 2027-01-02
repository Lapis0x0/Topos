import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { Button, Dialog, Icon, IconButton, Spinner } from '@topos/ui'
import { isModel, modelName, refOf, type ChatModel, type EmbeddingModel, type ModelProvider } from '../../shared/index.ts'
import { editModels, isChosen } from '../edits.ts'
import { remoteModels } from '../service.ts'
import { useModelsConfig } from './controls.tsx'
import { ACTIVITY } from './icons.ts'
import { useConnectivityTest, type Item, type Result } from './useConnectivityTest.ts'

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)}s`

/** Ask every model of a provider once and say how it went. */
export function ConnectivityTest({ ctx, provider, onClose }: { ctx: Context; provider: ModelProvider; onClose(): void }) {
  const t = useT(ctx)
  const config = useModelsConfig(ctx)
  const { results, test, testAll, stop } = useConnectivityTest()
  const chat = config.chatModels.filter(({ providerId }) => providerId === provider.id)
  const embedding = config.embeddingModels.filter(({ providerId }) => providerId === provider.id)
  const models = remoteModels(ctx)
  const chatItem = (model: ChatModel): Item => ({
    id: `chat:${model.model}`,
    run: async (signal) => ({ ms: await models.test(refOf(model), signal) }),
  })
  const embeddingItem = (model: EmbeddingModel): Item => ({
    id: `embedding:${model.model}`,
    run: async (signal) => {
      const from = performance.now()
      const dimension = await models.dimension(refOf(model), signal)
      return { dimension, ms: performance.now() - from }
    },
  })
  const items = [...chat.map(chatItem), ...embedding.map(embeddingItem)]
  const total = items.length
  const count = (status: Result['status']) => items.filter(({ id }) => results[id]?.status === status).length
  const [ok, fail, noKey, timeout, testing] = [count('ok'), count('fail'), count('no-key'), count('timeout'), count('testing')]
  const bad = fail + noKey + timeout
  const done = ok + bad
  // trying one model is not trying them all
  const running = testing > 0
  const summary = done
    ? `${t('models.test.okCount', { count: ok })}${bad ? ` · ${t('models.test.badCount', { count: bad })}` : ''}`
    : t('models.test.none')

  const row = (item: Item, model: ChatModel | EmbeddingModel, remove: () => Promise<void>, kept?: string) => (
    <div key={item.id} className="topos-models-test-row" data-model={model.model}>
      <div className="topos-models-test-name">
        <div>{modelName(model)}</div>
        <div className="topos-mono">{model.model}</div>
      </div>
      <Measure ctx={ctx} result={results[item.id]} />
      <Status ctx={ctx} result={results[item.id]} />
      <IconButton
        icon="trash"
        size="sm"
        label={kept ?? t('models.test.remove')}
        disabled={running || !!kept}
        onClick={() => void remove()}
      />
      <Button size="sm" disabled={running} aria-label={t('models.test.one')} onClick={() => void test(item)}>
        {results[item.id]?.status === 'testing' ? <Spinner /> : t('models.test.one')}
      </Button>
    </div>
  )

  return (
    <Dialog title={t('models.test.title')} width="wide" actions={<Button onClick={onClose}>{t('models.close')}</Button>} onClose={onClose}>
      <p className="topos-mono topos-models-test-provider">
        {provider.name} · {provider.baseUrl}
      </p>
      <div className="topos-models-test-summary">
        <div className="topos-models-test-passed">
          <strong>{done ? ok : '—'}</strong>/{total}
          <div className="topos-setting-description">{t('models.test.passed')}</div>
        </div>
        <div className="topos-models-test-progress">
          <div className="topos-setting-label">{summary}</div>
          <div
            className="topos-models-test-bar"
            role="progressbar"
            aria-label={t('models.test.title')}
            aria-valuemax={total}
            aria-valuenow={done}
          >
            {(['ok', 'fail', 'no-key', 'timeout', 'testing'] as const).map((status) => (
              <span key={status} data-status={status} style={{ width: `${(count(status) / Math.max(1, total)) * 100}%` }} />
            ))}
          </div>
        </div>
        {running ? (
          <Button onClick={stop}>{t('models.test.stop')}</Button>
        ) : (
          <Button variant="primary" icon={ACTIVITY} disabled={total === 0} onClick={() => testAll(items)}>
            {t(total > 0 && done === total ? 'models.test.again' : 'models.test.all')}
          </Button>
        )}
      </div>
      {total === 0 && <p className="topos-setting-empty">{t('models.test.empty')}</p>}
      {chat.length > 0 && (
        <h3 className="topos-models-test-group">
          {t('models.chat.title')} <span className="topos-models-count">{chat.length}</span>
        </h3>
      )}
      {chat.map((model) =>
        row(
          chatItem(model),
          model,
          () => editModels(ctx, ({ chatModels }) => ({ chatModels: chatModels.filter((other) => !isModel(refOf(model))(other)) })),
          isChosen(config, model) ? t('models.chosen.keep') : undefined,
        ),
      )}
      {embedding.length > 0 && (
        <h3 className="topos-models-test-group">
          {t('models.embedding.title')} <span className="topos-models-count">{embedding.length}</span>
        </h3>
      )}
      {embedding.map((model) =>
        row(embeddingItem(model), model, () =>
          editModels(ctx, ({ embeddingModels }) => ({ embeddingModels: embeddingModels.filter((other) => !isModel(refOf(model))(other)) })),
        ),
      )}
    </Dialog>
  )
}

/** How long the model took, or what went wrong. */
function Measure({ ctx, result }: { ctx: Context; result?: Result }) {
  const t = useT(ctx)
  if (!result || result.status === 'testing') return <span className="topos-models-measure">—</span>
  if (result.status === 'ok')
    return (
      <span className="topos-models-measure">
        {result.dimension === undefined ? t('models.test.firstText') : `${result.dimension} ${t('models.test.dimensions')} ·`}{' '}
        <b>{seconds(result.ms)}</b>
      </span>
    )
  const why = result.status === 'fail' ? result.message : t(`models.test.why.${result.status}`)
  return (
    <span className="topos-models-measure" data-status={result.status} title={why}>
      {why}
    </span>
  )
}

function Status({ ctx, result }: { ctx: Context; result?: Result }) {
  const t = useT(ctx)
  const status = result?.status ?? 'idle'
  const icon = { ok: 'check', fail: 'close', 'no-key': 'close', timeout: 'history' } as const
  return (
    <span className="topos-models-status" data-status={status}>
      {status in icon ? (
        <Icon icon={icon[status as keyof typeof icon]} size={12} />
      ) : status === 'testing' ? (
        <Spinner size={11} />
      ) : (
        <span className="topos-models-status-dot" />
      )}
      {t(`models.test.status.${status}`)}
    </span>
  )
}
