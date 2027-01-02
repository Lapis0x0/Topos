import type { Context } from '@topos/cordis'
import type { HostModels } from '@topos/models/host'
import { isHiddenPath, type FsChange } from '@topos/core/host'
import type { KnowledgeState } from '../shared/remote.ts'
import {
  DEFAULT_SETTINGS,
  embeddingKey,
  isLocalEmbedding,
  KNOWLEDGE_CONFIG_PATH,
  readSettings,
  type EmbeddingChoice,
  type KnowledgeSettingsValues,
} from '../shared/settings.ts'
import { AutoUpdater } from './autoUpdate.ts'
import { apiEmbedder, type Embedder } from './embedding.ts'
import { CACHE_DIR, KnowledgeEngine } from './engine.ts'
import { IndexService } from './indexService.ts'
import { LocalModels } from './local/models.ts'
import { transformersEntry } from './local/runtime.ts'
import { LocalSession } from './local/session.ts'
import { describeKnowledgeBases, searchTool } from './tool.ts'

const RUNS_PATH = `${CACHE_DIR}/runs.json`
/** Progress comes per chunk; the page hears of it this often at most. */
const PUBLISH_MS = 200

export interface KnowledgeHostConfig {
  /** This machine's folder for what does not belong in a vault: local models are kept there. */
  data: string
}

/** The knowledge bases: their indexes, kept up to date, the search tool for agents and what the client asks (`knowledge` of `ctx.rpc`). */
export function knowledgeHost(ctx: Context, config: KnowledgeHostConfig) {
  const { data } = config
  const logger = ctx.logger('knowledge')
  let settings: KnowledgeSettingsValues = DEFAULT_SETTINGS
  let embedder: { key: string; value: Embedder & { dispose?(): Promise<void> } } | null = null
  let indexVersion = 0
  let publishTimer: ReturnType<typeof setTimeout> | undefined
  let unregisterTool: (() => void) | null = null
  let toolDescription = ''
  let disposed = false

  const models = new LocalModels({
    dataDir: data,
    endpoint: () => settings.localEndpoint,
    fetch: ctx.net.fetch,
    onChange: () => publish(),
  })

  const createEmbedder = (choice: EmbeddingChoice): Embedder & { dispose?(): Promise<void> } => {
    if (!isLocalEmbedding(choice)) {
      return apiEmbedder(() => ctx.get('models', false) as HostModels | undefined, ctx.net.fetch, choice)
    }
    const entry = models.entry(choice.model)
    if (models.state(entry.id).status !== 'ready') {
      throw Object.assign(new Error(`The local model "${entry.displayName}" is not downloaded.`), { status: 400 })
    }
    return new LocalSession({ entry, modelDir: models.dir(entry), engine: transformersEntry(data), device: settings.localDevice })
  }

  const engine = new KnowledgeEngine({
    fs: ctx.fs,
    metadata: ctx.metadata,
    settings: () => settings,
    warn: (message, error) => logger.warn('%s: %s', message, error),
    embedder: (choice) => {
      // a worker started now would be ended by nobody
      if (disposed) throw new Error('The knowledge bases are closed.')
      const key = `${embeddingKey(choice)} ${isLocalEmbedding(choice) ? settings.localDevice : ''}`
      if (embedder?.key !== key) {
        void embedder?.value.dispose?.()
        embedder = null
        embedder = { key, value: createEmbedder(choice) }
      }
      return embedder.value
    },
  })

  const service = new IndexService({
    execute: async (kbId, options) => {
      try {
        return await engine.execute(kbId, options)
      } finally {
        indexVersion++
        void updateTool()
      }
    },
    knowledgeBaseIds: () => settings.knowledgeBases.map(({ id }) => id),
    load: async () => {
      try {
        return JSON.parse(new TextDecoder().decode(await ctx.fs.read(RUNS_PATH)))
      } catch {
        return null
      }
    },
    save: (runs) => ctx.fs.write(RUNS_PATH, new TextEncoder().encode(JSON.stringify(runs))),
    onChange: () => publish(),
  })

  const auto = new AutoUpdater({
    settings: () => settings,
    ready: () => !isLocalEmbedding(settings.embedding) || models.state(settings.embedding!.model).status === 'ready',
    runIndex: (kbId, paths) => service.request(kbId, { mode: 'sync', paths, trigger: 'auto', retryPolicy: 'transient' }),
    retryCount: (kbId) => service.run(kbId).retryCount,
    markRetryScheduled: (kbId, patch) => service.markRetryScheduled(kbId, patch),
    clearRetryScheduled: (kbId) => service.clearRetryScheduled(kbId),
  })

  const state = (): KnowledgeState => ({
    runs: Object.fromEntries(service.runs),
    activeKbId: service.activeKbId,
    queuedKbIds: service.queuedKbIds,
    localModels: models.snapshot(),
    indexVersion,
  })

  function publish() {
    if (publishTimer || disposed) return
    publishTimer = setTimeout(() => {
      publishTimer = undefined
      ctx.rpc.publish('knowledge/state', state())
    }, PUBLISH_MS)
  }

  /** The search tool is offered only while there is an index, and names the bases as they are now. */
  async function updateTool() {
    const has = await engine.hasIndex().catch(() => false)
    if (disposed) return
    const description = has ? describeKnowledgeBases(settings.knowledgeBases) : ''
    if (description === toolDescription) return
    unregisterTool?.()
    unregisterTool = has
      ? ctx.agentTools.register(searchTool(settings.knowledgeBases, (query, options) => engine.search(query, options)))
      : null
    toolDescription = description
  }

  async function loadSettings() {
    const previous = settings
    try {
      settings = readSettings(JSON.parse(new TextDecoder().decode(await ctx.fs.read(KNOWLEDGE_CONFIG_PATH))))
    } catch {
      settings = DEFAULT_SETTINGS
    }
    const ids = new Set(settings.knowledgeBases.map(({ id }) => id))
    for (const { id } of previous.knowledgeBases) {
      if (ids.has(id)) continue
      await service.forget(id)
      await engine.remove(id)
    }
    const key = (values: KnowledgeSettingsValues) => values.embedding && embeddingKey(values.embedding)
    // a run with the old model would fill the old model's index
    if (previous.embedding && key(previous) !== key(settings)) {
      service.cancel()
      engine.forget()
    }
    indexVersion++
    publish()
    await updateTool()
  }

  function onChanges(changes: FsChange[]) {
    for (const change of changes) {
      if (change.path === KNOWLEDGE_CONFIG_PATH) {
        void queue(loadSettings)
        continue
      }
      if (isHiddenPath(change.path)) continue
      if (change.entryKind === 'directory') {
        if (change.kind === 'rename' || change.kind === 'delete') auto.changed(change.path, true)
        continue
      }
      auto.changed(change.path)
      if (change.oldPath !== undefined) auto.changed(change.oldPath)
    }
  }

  let chain: Promise<void> = Promise.resolve()
  const queue = (task: () => Promise<void>) => (chain = chain.then(task).catch((error: unknown) => logger.warn(error)))

  /** Settings and what is on disk are read before anything is answered. */
  const ready = queue(async () => {
    await loadSettings()
    await models.scan()
    await service.initialize()
    for (const { id } of settings.knowledgeBases) {
      const run = service.run(id)
      if (run.status === 'retry_scheduled' && run.trigger === 'auto') auto.restore(id, run.retryAt ?? Date.now())
    }
    // what changed while the app was closed: looked for once edits have paused
    if (await engine.hasIndex()) auto.changed('', true)
    await updateTool()
  })

  const index = async (kbIds: string[], mode: 'sync' | 'rebuild') => {
    await ready
    for (const kbId of kbIds) {
      service.request(kbId, { mode, trigger: 'manual', retryPolicy: 'transient' }).catch((error: unknown) => logger.warn(error))
    }
  }

  // before what brings in work, to be undone after it
  ctx.effect(() => async () => {
    disposed = true
    clearTimeout(publishTimer)
    auto.dispose()
    await service.dispose()
    await models.dispose()
    await embedder?.value.dispose?.()
    await chain
  })

  ctx.rpc.expose('knowledge', {
    state: async () => {
      await ready
      return state()
    },
    stats: async () => {
      await chain
      return engine.stats()
    },
    index,
    indexFile: async (kbIds, path) => {
      await ready
      for (const kbId of kbIds) await service.request(kbId, { mode: 'sync', paths: [path], trigger: 'manual', retryPolicy: 'none' })
    },
    cancel: async (kbId) => service.cancel(kbId),
    similar: async (path, kbIds) => {
      await chain
      return engine.similar(path, kbIds)
    },
    indexedCount: async (kbIds) => {
      await chain
      return engine.indexedCount(kbIds)
    },
    download: async (modelId) => {
      await ready
      // answers at once; how it goes is in the state
      models.download(modelId).then(
        () => void updateTool(),
        (error: unknown) => logger.warn(error),
      )
    },
    cancelDownload: async (modelId) => models.cancel(modelId),
    removeModel: async (modelId) => {
      await embedder?.value.dispose?.()
      embedder = null
      await models.remove(modelId)
    },
    indexData: async () => {
      await chain
      return engine.indexData()
    },
    removeIndex: async (kbId, key) => {
      await service.forget(kbId)
      await engine.remove(kbId, key)
      indexVersion++
      publish()
      await updateTool()
    },
  })

  ctx.on('fs/changed', onChanges)
}
knowledgeHost.inject = ['fs', 'metadata', 'rpc', 'agentTools', 'net']
