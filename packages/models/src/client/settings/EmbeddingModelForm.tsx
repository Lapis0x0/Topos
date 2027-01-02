import { useEffect, useId, useRef, useState } from 'react'
import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { Button, Dialog, FormError, SettingRow } from '@topos/ui'
import { isModel, ModelError, refOf, type EmbeddingModel, type ModelProvider } from '../../shared/index.ts'
import { editModels } from '../edits.ts'
import { remoteModels } from '../service.ts'
import { Available } from './ChatModelForm.tsx'
import { useModelsConfig } from './controls.tsx'
import { useAvailable } from './useAvailable.ts'

/** Add an embedding model to a provider, or change `model`. It is asked once, for how long its vectors are. */
export function EmbeddingModelForm({
  ctx,
  provider,
  model: edited,
  onClose,
}: {
  ctx: Context
  provider: ModelProvider
  model?: EmbeddingModel
  onClose(): void
}) {
  const t = useT(ctx)
  const form = useId()
  const { embeddingModels } = useModelsConfig(ctx)
  const available = useAvailable(ctx, provider.id, 'embedding')
  const [id, setId] = useState(edited?.model ?? '')
  const [name, setName] = useState(edited?.name ?? '')
  const [problem, setProblem] = useState('')
  const [asking, setAsking] = useState(false)
  const stop = useRef<AbortController>(null)
  useEffect(() => () => stop.current?.abort(), [])

  const save = async () => {
    const ref = { provider: provider.id, model: id.trim() }
    if (!ref.model) return setProblem(t('models.chat.idMissing'))
    if (ref.model !== edited?.model && embeddingModels.some(isModel(ref))) return setProblem(t('models.chat.idTaken', { model: ref.model }))
    const { signal } = (stop.current = new AbortController())
    setProblem('')
    setAsking(true)
    try {
      const dimension = ref.model === edited?.model ? edited.dimension : await remoteModels(ctx).dimension(ref, signal)
      const shown = name.trim()
      const next: EmbeddingModel = {
        ...edited,
        providerId: provider.id,
        model: ref.model,
        name: shown && shown !== ref.model ? shown : undefined,
        dimension,
      }
      await editModels(ctx, (config) => ({
        embeddingModels: edited
          ? config.embeddingModels.map((other) => (isModel(refOf(edited))(other) ? next : other))
          : [...config.embeddingModels, next],
      }))
      onClose()
    } catch (error) {
      if (signal.aborted) return
      const known = error instanceof ModelError && (error.code === 'timeout' || error.code === 'no-key')
      setProblem(known ? t(`models.test.why.${error.code}`) : (error as Error).message)
      setAsking(false)
    }
  }

  return (
    <Dialog
      title={t(edited ? 'models.embedding.edit' : 'models.embedding.add')}
      width="wide"
      actions={
        <>
          <Button onClick={onClose}>{t('models.cancel')}</Button>
          <Button variant="primary" type="submit" form={form} disabled={asking}>
            {t(asking ? 'models.embedding.asking' : edited ? 'models.save' : 'models.add')}
          </Button>
        </>
      }
      onClose={onClose}
    >
      <form
        id={form}
        className="topos-models-form"
        autoComplete="off"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Available
          ctx={ctx}
          available={available}
          value={id}
          disabled={asking}
          onChange={(model) => {
            setId(model)
            setName('')
          }}
        />
        <SettingRow label={t('models.chat.id')} description={t('models.chat.idDescription')}>
          <input
            className="topos-input"
            aria-label={t('models.chat.id')}
            required
            placeholder="text-embedding-3-small"
            spellCheck={false}
            disabled={asking}
            value={id}
            onChange={(event) => setId(event.target.value)}
          />
        </SettingRow>
        <SettingRow label={t('models.chat.name')}>
          <input
            className="topos-input"
            aria-label={t('models.chat.name')}
            placeholder={id || t('models.chat.namePlaceholder')}
            disabled={asking}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </SettingRow>
        <FormError>{problem}</FormError>
      </form>
    </Dialog>
  )
}
