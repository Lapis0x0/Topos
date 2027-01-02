import { useEffect, useState } from 'react'
import { Service, type Context } from '@topos/cordis'
import { Observable, useObservable, useT } from '@topos/core/client'
import { MODELS_CONFIG, modelName, readModelsConfig } from '@topos/models/shared'
import type { KnowledgeBaseStats, KnowledgeRemoteApi, KnowledgeState } from '../shared/remote.ts'
import { KNOWLEDGE_CONFIG, readSettings, type KnowledgeSettingsValues } from '../shared/settings.ts'
import type { MessageKey } from './messages.ts'

declare module '@topos/cordis' {
  interface Context {
    knowledge: Knowledge
  }
}

declare module '@topos/core/client' {
  interface RemoteServices {
    knowledge: KnowledgeRemoteApi
  }
  interface RemoteEvents {
    'knowledge/state': KnowledgeState
  }
}

/** An embedding model set up under the app's models. */
export interface ApiEmbeddingModel {
  provider: string
  model: string
  label: string
  dimension: number
}

export function apiEmbeddingModels(values: Readonly<Record<string, unknown>>): ApiEmbeddingModel[] {
  const { providers, embeddingModels } = readModelsConfig(values)
  return embeddingModels.map((model) => ({
    provider: model.providerId,
    model: model.model,
    label: `${providers.find(({ id }) => id === model.providerId)?.name ?? model.providerId} · ${modelName(model)}`,
    dimension: model.dimension,
  }))
}

/**
 * The knowledge bases as the page knows them (`ctx.knowledge`). Its `ctx` is
 * this plugin's own, so that the settings component works in whoever's settings
 * page it is put.
 */
export class Knowledge extends Service {
  static inject = ['config', 'remote', 'i18n', 'vault', 'workspace', 'dialogs', 'notifications', 'plugins', 'previews']

  readonly state = new Observable<KnowledgeState | null>(null)
  readonly own: Context

  constructor(ctx: Context) {
    super(ctx, 'knowledge')
    this.own = ctx
    ctx.remote.subscribe('knowledge/state', (state) => this.state.set(state))
  }

  get api() {
    return this.own.remote.service('knowledge')
  }

  /** Ask for the state once, for what opens before anything changes. */
  load(): void {
    void this.api.state().then((state) => this.state.set(state))
  }

  settings(): KnowledgeSettingsValues {
    return readSettings(this.own.config.values(KNOWLEDGE_CONFIG).getSnapshot())
  }

  update(patch: Partial<KnowledgeSettingsValues>): Promise<void> {
    return this.own.config.update(KNOWLEDGE_CONFIG, patch)
  }
}

export function useKnowledge(knowledge: Knowledge) {
  const ctx = knowledge.own
  const t = useT(ctx)
  const values = useObservable(ctx.config.values(KNOWLEDGE_CONFIG))
  const models = useObservable(ctx.config.values(MODELS_CONFIG))
  const state = useObservable(knowledge.state)
  useEffect(() => knowledge.load(), [knowledge])
  return {
    ctx,
    t: (key: MessageKey, params?: Record<string, string | number>) => t(`knowledge.${key}`, params),
    settings: readSettings(values),
    apiModels: apiEmbeddingModels(models),
    state,
  }
}

/** Counts of each base on disk, asked again whenever the index or the scope changed. */
export function useStats(knowledge: Knowledge, version: number | undefined): Record<string, KnowledgeBaseStats> {
  const [stats, setStats] = useState<Record<string, KnowledgeBaseStats>>({})
  const values = useObservable(knowledge.own.config.values(KNOWLEDGE_CONFIG))
  const files = useObservable(knowledge.own.vault.entries)
  useEffect(() => {
    let stale = false
    // edits come in bursts: counted once they pause
    const timer = setTimeout(() => {
      void knowledge.api.stats().then((next) => {
        if (!stale) setStats(next)
      })
    }, 400)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [knowledge, version, values, files])
  return stats
}
