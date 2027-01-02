import type { CliHost } from '../../core/cli-runtime/cli-host.ts'

import type { CliConversationRunSummary, CliModelCatalogSnapshot, HermesProfile } from '../../core/cli-runtime/conversation.ts'
import { createAntigravityRuntimeFactory } from './antigravity/factory.ts'
import type { ClaudeRuntimeOptions } from './claude/factory.ts'
import { createClaudeRuntimeFactory } from './claude/factory.ts'
import { createCliChatRuntimeActions } from './cli-actions.ts'
import { createCodebuddyRuntimeFactory } from './codebuddy/factory.ts'
import type { CodexRuntimeOptions } from './codex/factory.ts'
import { createCodexRuntimeFactory } from './codex/factory.ts'
import { CliConversationController } from './conversation-controller.ts'
import { createGrokRuntimeFactory } from './grok/factory.ts'
import { createHermesRuntimeFactory } from './hermes/factory.ts'
import { discoverHermesProfiles } from './hermes/profiles.ts'
import { loadLoginShellEnvironment } from './login-shell-env.ts'
import { CliModelCatalogService } from './model-catalog.ts'
import { createOmpRuntimeFactory } from './omp/factory.ts'
import { createOpencodeRuntimeFactory } from './opencode/factory.ts'
import { createPiRuntimeFactory } from './pi/factory.ts'
import { FileCliModelCatalogStore } from './model-catalog-store.ts'
import type { CliSessionIndexStore } from './session-index.ts'
import { CliSessionService } from './session-service.ts'
import type {
  CliActiveRunState,
  CliRuntime,
  CliRuntimeFactories,
  CliRuntimeFactory,
  CliRuntimeFactoryDeps,
  CliRuntimeId,
  CliRuntimeRunState,
  CliSessionRef,
} from '../../core/cli-runtime/types.ts'
import { FileCliSessionIndexStore } from './session-index-store.ts'

export type { CliRuntimeFactories }

/** Deps available to whatever builds the default (or a caller-injected) factory table. */
export type CliRuntimeFactoriesLoaderDeps = CliRuntimeFactoryDeps &
  Readonly<{
    topos: CliRuntimeFactory
    getClaudeRuntimeOptions?: () => ClaudeRuntimeOptions
    getCodexRuntimeOptions?: () => CodexRuntimeOptions
  }>

export type CliRuntimeCoordinatorOptions = Readonly<{
  host: CliHost
  /** The agent that comes with Topos, which needs more of the app than `host`. */
  topos: CliRuntimeFactory
  getClaudeRuntimeOptions?: () => ClaudeRuntimeOptions
  getCodexRuntimeOptions?: () => CodexRuntimeOptions
  loadRuntimeFactories?: (deps: CliRuntimeFactoriesLoaderDeps) => CliRuntimeFactories | Promise<CliRuntimeFactories>
}>

/**
 * Keeps an opened conversation alive until the caller either `commit`s it
 * as the scope's selection for its runtime or `release`s it. Releasing after
 * a commit is a no-op, so callers can release unconditionally in `finally`.
 */
export type CliConversationLease = {
  readonly controller: CliConversationController
  commit(): void
  release(): void
}

export type CliRuntimeScope = {
  readonly sessionService: CliSessionService
  readonly chatRuntimeActions: ReturnType<typeof createCliChatRuntimeActions>

  resolveRuntime(runtimeId: CliRuntimeId): CliRuntime
  /**
   * The scope's selected conversation for `runtimeId`, reused only while it
   * runs under `profileId` (see `createConversationRuntime`); otherwise a
   * brand-new conversation under that profile becomes the selection.
   */
  selectConversationRuntime(runtimeId: CliRuntimeId, profileId?: string): CliConversationController
  /**
   * `profileId` picks which Hermes profile (see `CliSessionRef.profileId`)
   * a brand-new conversation launches under; ignored by runtimes without a
   * profile concept. Undefined means that runtime's own default.
   */
  createConversationRuntime(runtimeId: CliRuntimeId, profileId?: string, surfaceId?: string): CliConversationController
  selectConversationSession(ref: CliSessionRef): CliConversationController
  /**
   * Opens `ref` without selecting it, for opens that finish asynchronously.
   * The view's current conversation stays selected and alive until the
   * caller commits, so a failed or superseded open never leaves the view
   * holding a disposed controller.
   */
  openConversationSession(ref: CliSessionRef): CliConversationLease
  getModelCatalogSnapshot(): CliModelCatalogSnapshot
  subscribeToModelCatalog(listener: () => void): () => void
  warmModelCatalog(runtimeId: CliRuntimeId): Promise<void>
  warmConversationRuntime(runtimeId: CliRuntimeId): Promise<void>
  /** Discovers Hermes profiles (`default` plus any under `profiles/`). Empty/single-entry for other runtimes' callers — Hermes-specific, not gated by which runtime is active. */
  listHermesProfiles(): Promise<readonly HermesProfile[]>
  dispose(): Promise<void>
}

export type CliConversationRunSummarySubscriber = (summaries: Map<string, CliConversationRunSummary>) => void

export type CliRuntimeCoordinator = {
  createScope(): CliRuntimeScope
  /**
   * Feeds live CLI runs to process monitoring. Scoped to the coordinator
   * rather than a scope because a run outlives the view that started it.
   */
  subscribeToRunSummaries(callback: CliConversationRunSummarySubscriber): () => void
  getRunState(conversationId: string): CliRuntimeRunState | undefined
  dispose(): Promise<void>
}

const defaultLoadRuntimeFactories = async (deps: CliRuntimeFactoriesLoaderDeps): Promise<CliRuntimeFactories> => {
  const [
    claudeFactory,
    codexFactory,
    hermesFactory,
    piFactory,
    ompFactory,
    grokFactory,
    codebuddyFactory,
    antigravityFactory,
    opencodeFactory,
  ] = await Promise.all([
    createClaudeRuntimeFactory(deps),
    createCodexRuntimeFactory(deps),
    createHermesRuntimeFactory(deps),
    createPiRuntimeFactory(deps),
    createOmpRuntimeFactory(deps),
    createGrokRuntimeFactory(deps),
    createCodebuddyRuntimeFactory(deps),
    createAntigravityRuntimeFactory(deps),
    createOpencodeRuntimeFactory(deps),
  ])
  return {
    topos: deps.topos,
    'claude-code': claudeFactory,
    codex: codexFactory,
    hermes: hermesFactory,
    pi: piFactory,
    omp: ompFactory,
    grok: grokFactory,
    codebuddy: codebuddyFactory,
    antigravity: antigravityFactory,
    opencode: opencodeFactory,
  }
}

type ConversationRuntimeRecord = {
  runtime: CliRuntime
  controller: CliConversationController
  scopeReferences: number
  unsubscribe: () => void
  disposePromise: Promise<void> | null
}

const ACTIVE_CONVERSATION_STATES: ReadonlySet<CliRuntimeRunState> = new Set<CliActiveRunState>([
  'running',
  'waiting_for_approval',
  'waiting_for_user',
])

const isActiveRunState = (state: CliRuntimeRunState): state is CliActiveRunState => ACTIVE_CONVERSATION_STATES.has(state)

const fingerprintRunSummaries = (summaries: ReadonlyMap<string, CliConversationRunSummary>): string =>
  [...summaries.values()]
    .map((summary) => `${summary.conversationId}:${summary.runState}`)
    .sort()
    .join('|')

const isSameSession = (left: CliSessionRef, right: CliSessionRef): boolean =>
  left.runtimeId === right.runtimeId && left.nativeSessionId === right.nativeSessionId

class HostCliRuntimeWorkspace {
  private readonly runtimes = new Map<CliRuntimeId, CliRuntime>()
  private readonly ownedRuntimes = new Set<CliRuntime>()
  private readonly conversations = new Set<ConversationRuntimeRecord>()
  private readonly conversationByController = new Map<CliConversationController, ConversationRuntimeRecord>()
  private readonly conversationDisposals = new Set<Promise<void>>()
  private readonly runSummarySubscribers = new Set<CliConversationRunSummarySubscriber>()
  private lastRunSummaryFingerprint = ''
  private readonly modelCatalog: CliModelCatalogService
  private sessionServiceInstance: CliSessionService | null = null
  private disposePromise: Promise<void> | null = null
  private disposing = false
  /**
   * Memoizes `loadLoginShellEnvironment()` for Hermes profile discovery only
   * — that call synchronously spawns a login shell (`zsh -ilc`), so without
   * this every profile-selector mount and popover open would block Obsidian's
   * render thread again. Scoped to this workspace instance (one per
   * coordinator) rather than made a module-level/global cache: it must never
   * touch `hermes/factory.ts`'s own `loadLoginShellEnvironment()` call, which
   * intentionally re-runs on every host respawn so an install or path
   * override picked up after startup still takes effect without restarting
   * Obsidian. `discoverHermesProfiles()` itself is still invoked fresh on
   * every call below, so newly created/deleted profile directories are
   * always reflected immediately.
   */
  private hermesLoginShellEnvironmentPromise: Promise<NodeJS.ProcessEnv> | null = null

  readonly chatRuntimeActions = createCliChatRuntimeActions((ref) => {
    const record = this.resolveConversationRecord(ref)
    if (!record) return undefined
    return {
      runtime: record.runtime,
      settleToolCard: (toolCallId, response) => record.controller.settleToolCard(toolCallId, response),
    }
  })

  constructor(
    private readonly options: CliRuntimeCoordinatorOptions,
    private readonly factories: CliRuntimeFactories,
    private readonly indexStore: CliSessionIndexStore,
  ) {
    this.modelCatalog = new CliModelCatalogService(new FileCliModelCatalogStore(options.host.files))
  }

  get sessionService(): CliSessionService {
    this.assertActive()
    this.sessionServiceInstance ??= new CliSessionService({
      indexStore: this.indexStore,
    })
    return this.sessionServiceInstance
  }

  resolveRuntime(runtimeId: CliRuntimeId): CliRuntime {
    this.assertActive()
    const existing = this.runtimes.get(runtimeId)
    if (existing) return existing

    const runtime = this.instantiateRuntime(runtimeId)
    this.runtimes.set(runtimeId, runtime)
    return runtime
  }

  selectConversationRuntime(runtimeId: CliRuntimeId, profileId?: string, surfaceId?: string): CliConversationController {
    this.assertActive()
    const runtime = this.instantiateRuntime(runtimeId, profileId)
    const controller = new CliConversationController(
      runtime,
      () => this.modelCatalog.getSnapshot().get(runtimeId) ?? [],
      (ref, sourceUserMessageId, summary) => this.sessionService.recordTurnEditSummary(ref, sourceUserMessageId, summary),
      (ref, usage) => this.sessionService.rememberContextUsage(ref, usage),
      surfaceId,
    )
    const record: ConversationRuntimeRecord = {
      runtime,
      controller,
      scopeReferences: 0,
      unsubscribe: () => undefined,
      disposePromise: null,
    }
    this.conversations.add(record)
    this.conversationByController.set(controller, record)
    record.unsubscribe = controller.subscribe(() => {
      const models = controller.getSnapshot().configuration?.models
      if (models && models.length > 0) {
        void this.modelCatalog.record(runtimeId, models)
      }
      this.emitRunSummaries()
      if (record.scopeReferences === 0) {
        void this.disposeConversationIfInactive(record).catch((error) => {
          console.error('Failed to release inactive CLI runtime', error)
        })
      }
    })
    return controller
  }

  getActiveRunSummaries(): Map<string, CliConversationRunSummary> {
    const summaries = new Map<string, CliConversationRunSummary>()
    for (const record of this.conversations) {
      if (record.disposePromise) continue
      const conversationId = record.controller.getConversationId()
      if (!conversationId) continue
      const { runState, runtimeId } = record.controller.getSnapshot()
      if (!isActiveRunState(runState)) continue
      summaries.set(conversationId, { conversationId, runtimeId, runState })
    }
    return summaries
  }

  /** How the run of a conversation stands, also one that has just ended. */
  getRunState(conversationId: string): CliRuntimeRunState | undefined {
    for (const record of this.conversations) {
      if (record.controller.getConversationId() === conversationId) return record.controller.getSnapshot().runState
    }
    return undefined
  }

  subscribeToRunSummaries(callback: CliConversationRunSummarySubscriber): () => void {
    this.runSummarySubscribers.add(callback)
    const summaries = this.getActiveRunSummaries()
    // The subscriber now knows this state, so later diffs must compare
    // against it rather than against whatever was last broadcast.
    this.lastRunSummaryFingerprint = fingerprintRunSummaries(summaries)
    callback(summaries)
    return () => {
      this.runSummarySubscribers.delete(callback)
    }
  }

  /**
   * Controllers publish on every streamed chunk, so only a change in the set of
   * live runs is forwarded to monitoring.
   */
  private emitRunSummaries(): void {
    if (this.runSummarySubscribers.size === 0) return
    const summaries = this.getActiveRunSummaries()
    const fingerprint = fingerprintRunSummaries(summaries)
    if (fingerprint === this.lastRunSummaryFingerprint) return
    this.lastRunSummaryFingerprint = fingerprint
    for (const subscriber of this.runSummarySubscribers) {
      try {
        subscriber(new Map(summaries))
      } catch (error) {
        console.error('CLI run summary subscriber failed', error)
      }
    }
  }

  retainConversation(controller: CliConversationController): void {
    this.assertActive()
    const record = this.conversationByController.get(controller)
    if (!record || record.disposePromise) {
      throw new Error('CLI conversation controller is no longer available.')
    }
    record.scopeReferences += 1
  }

  releaseConversation(controller: CliConversationController): Promise<void> {
    const record = this.conversationByController.get(controller)
    if (!record) return Promise.resolve()
    if (record.scopeReferences === 0) {
      throw new Error('CLI conversation controller was released twice.')
    }
    record.scopeReferences -= 1
    return this.disposeConversationIfInactive(record)
  }

  getModelCatalogSnapshot(): CliModelCatalogSnapshot {
    return this.modelCatalog.getSnapshot()
  }

  subscribeToModelCatalog(listener: () => void): () => void {
    return this.modelCatalog.subscribe(listener)
  }

  async warmModelCatalog(runtimeId: CliRuntimeId): Promise<void> {
    await this.modelCatalog.load()
    const runtime = this.resolveRuntime(runtimeId)
    if (!runtime.listModels) return
    await this.modelCatalog.refresh(runtimeId, () => runtime.listModels!())
  }

  async warmConversationRuntime(runtimeId: CliRuntimeId): Promise<void> {
    this.assertActive()
    await this.factories[runtimeId].warm?.()
  }

  async listHermesProfiles(): Promise<readonly HermesProfile[]> {
    this.assertActive()
    // Must read the same environment snapshot command resolution and process
    // launch use (`hermes/factory.ts`'s `resolveProcessOptionsForProfile`) —
    // `process.env` alone omits shell-rc exports (e.g. a custom
    // `HERMES_HOME`) that macOS GUI apps don't inherit, which would otherwise
    // make this list a different set of profiles than what actually launches.
    // The environment resolution itself is memoized (see the field's doc
    // comment); the directory scan below is not, so newly added/removed
    // profiles are always picked up.
    this.hermesLoginShellEnvironmentPromise ??= loadLoginShellEnvironment() as Promise<NodeJS.ProcessEnv>
    const env = await this.hermesLoginShellEnvironmentPromise
    return discoverHermesProfiles(env)
  }

  selectConversationSession(ref: CliSessionRef): CliConversationController {
    this.assertActive()
    return (
      [...this.conversations].find((record) => {
        const selectedRef = record.controller.getSnapshot().sessionRef
        return selectedRef !== null && isSameSession(selectedRef, ref)
      })?.controller ?? this.selectConversationRuntime(ref.runtimeId, ref.profileId)
    )
  }

  private resolveConversationRecord(ref: CliSessionRef): ConversationRuntimeRecord | undefined {
    return [...this.conversations].find((record) => {
      const selectedRef = record.controller.getSnapshot().sessionRef
      return selectedRef !== null && isSameSession(selectedRef, ref)
    })
  }

  dispose(): Promise<void> {
    this.disposing = true
    this.disposePromise ??= this.disposeOwnedResources()
    return this.disposePromise
  }

  private async disposeOwnedResources(): Promise<void> {
    try {
      for (const record of this.conversations) {
        void this.disposeConversationRecord(record)
      }
      const results = await Promise.allSettled([
        ...this.conversationDisposals,
        ...[...this.ownedRuntimes].map((runtime) => runtime.dispose()),
      ])
      const factoryDisposeResults = await Promise.allSettled(
        Object.values(this.factories).map((factory) => factory.dispose?.() ?? Promise.resolve()),
      )
      const failure = [...results, ...factoryDisposeResults].find((result): result is PromiseRejectedResult => result.status === 'rejected')
      if (failure) throw failure.reason
    } finally {
      this.conversations.clear()
      this.conversationByController.clear()
    }
  }

  private disposeConversationIfInactive(record: ConversationRuntimeRecord): Promise<void> {
    const snapshot = record.controller.getSnapshot()
    if (record.scopeReferences > 0 || snapshot.isCompacting === true || ACTIVE_CONVERSATION_STATES.has(snapshot.runState)) {
      return Promise.resolve()
    }
    return this.disposeConversationRecord(record)
  }

  private disposeConversationRecord(record: ConversationRuntimeRecord): Promise<void> {
    if (record.disposePromise) return record.disposePromise
    this.conversations.delete(record)
    this.conversationByController.delete(record.controller)
    this.ownedRuntimes.delete(record.runtime)
    record.unsubscribe()
    record.controller.dispose()
    const disposePromise = record.runtime.dispose()
    record.disposePromise = disposePromise
    this.conversationDisposals.add(disposePromise)
    void disposePromise.then(
      () => this.conversationDisposals.delete(disposePromise),
      () => this.conversationDisposals.delete(disposePromise),
    )
    this.emitRunSummaries()
    return disposePromise
  }

  private assertActive(): void {
    if (this.disposing) throw new Error('CLI runtime scope is disposed.')
  }

  private instantiateRuntime(runtimeId: CliRuntimeId, profileId?: string): CliRuntime {
    const runtime = this.factories[runtimeId].create({
      host: this.options.host,
      vaultPath: this.options.host.vaultPath,
      ...(profileId ? { profileId } : {}),
    })
    this.ownedRuntimes.add(runtime)
    if (runtime.runtimeId !== runtimeId) {
      throw new Error(`CLI runtime factory returned ${runtime.runtimeId} for ${runtimeId}.`)
    }
    this.options.host.followRuntime?.(runtime)
    return runtime
  }
}

class HostCliRuntimeScope implements CliRuntimeScope {
  private readonly selectedControllers = new Map<CliRuntimeId, { controller: CliConversationController; profileId: string | undefined }>()
  private readonly leases = new Set<() => Promise<void>>()
  private disposed = false
  private disposePromise: Promise<void> | null = null

  constructor(
    private readonly workspace: HostCliRuntimeWorkspace,
    private readonly onDisposed: (scope: HostCliRuntimeScope) => void,
  ) {}

  get sessionService(): CliSessionService {
    this.assertActive()
    return this.workspace.sessionService
  }

  get chatRuntimeActions(): ReturnType<typeof createCliChatRuntimeActions> {
    this.assertActive()
    return this.workspace.chatRuntimeActions
  }

  resolveRuntime(runtimeId: CliRuntimeId): CliRuntime {
    this.assertActive()
    return this.workspace.resolveRuntime(runtimeId)
  }

  selectConversationRuntime(runtimeId: CliRuntimeId, profileId?: string): CliConversationController {
    this.assertActive()
    const selected = this.selectedControllers.get(runtimeId)
    if (selected && selected.profileId === profileId) {
      return selected.controller
    }
    return this.createConversationRuntime(runtimeId, profileId)
  }

  createConversationRuntime(runtimeId: CliRuntimeId, profileId?: string, surfaceId?: string): CliConversationController {
    this.assertActive()
    const controller = this.workspace.selectConversationRuntime(runtimeId, profileId, surfaceId)
    this.selectController(runtimeId, controller, profileId)
    return controller
  }

  selectConversationSession(ref: CliSessionRef): CliConversationController {
    this.assertActive()
    const controller = this.workspace.selectConversationSession(ref)
    this.selectController(ref.runtimeId, controller, ref.profileId)
    return controller
  }

  openConversationSession(ref: CliSessionRef): CliConversationLease {
    this.assertActive()
    const controller = this.workspace.selectConversationSession(ref)
    this.workspace.retainConversation(controller)
    const release = (): Promise<void> => {
      if (!this.leases.delete(release)) return Promise.resolve()
      return this.workspace.releaseConversation(controller)
    }
    this.leases.add(release)
    return {
      controller,
      commit: () => {
        if (!this.leases.has(release)) {
          throw new Error('CLI conversation lease is no longer held.')
        }
        this.selectController(ref.runtimeId, controller, ref.profileId)
        void release()
      },
      release: () => {
        void release().catch((error) => {
          console.error('Failed to release opened CLI runtime', error)
        })
      },
    }
  }

  getModelCatalogSnapshot(): CliModelCatalogSnapshot {
    this.assertActive()
    return this.workspace.getModelCatalogSnapshot()
  }

  subscribeToModelCatalog(listener: () => void): () => void {
    this.assertActive()
    return this.workspace.subscribeToModelCatalog(listener)
  }

  warmModelCatalog(runtimeId: CliRuntimeId): Promise<void> {
    this.assertActive()
    return this.workspace.warmModelCatalog(runtimeId)
  }

  warmConversationRuntime(runtimeId: CliRuntimeId): Promise<void> {
    this.assertActive()
    return this.workspace.warmConversationRuntime(runtimeId)
  }

  listHermesProfiles(): Promise<readonly HermesProfile[]> {
    this.assertActive()
    return this.workspace.listHermesProfiles()
  }

  dispose(): Promise<void> {
    this.disposePromise ??= Promise.resolve().then(async () => {
      this.disposed = true
      const controllers = [...this.selectedControllers.values()].map((selected) => selected.controller)
      this.selectedControllers.clear()
      const leases = [...this.leases]
      this.onDisposed(this)
      const results = await Promise.allSettled([
        ...controllers.map((controller) => this.workspace.releaseConversation(controller)),
        ...leases.map((release) => release()),
      ])
      const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')
      if (failure) throw failure.reason
    })
    return this.disposePromise
  }

  private selectController(runtimeId: CliRuntimeId, controller: CliConversationController, profileId: string | undefined): void {
    const previous = this.selectedControllers.get(runtimeId)?.controller
    if (previous === controller) return
    this.workspace.retainConversation(controller)
    this.selectedControllers.set(runtimeId, { controller, profileId })
    if (previous) {
      void this.workspace.releaseConversation(previous).catch((error) => {
        console.error('Failed to release replaced CLI runtime', error)
      })
    }
  }

  private assertActive(): void {
    if (this.disposed) throw new Error('CLI runtime scope is disposed.')
  }
}

class HostCliRuntimeCoordinator implements CliRuntimeCoordinator {
  private readonly scopes = new Set<HostCliRuntimeScope>()
  private readonly indexStore: CliSessionIndexStore
  private readonly workspace: HostCliRuntimeWorkspace
  private disposePromise: Promise<void> | null = null
  private disposing = false

  constructor(options: CliRuntimeCoordinatorOptions, factories: CliRuntimeFactories) {
    this.indexStore = new FileCliSessionIndexStore(options.host.files)
    this.workspace = new HostCliRuntimeWorkspace(options, factories, this.indexStore)
  }

  createScope(): CliRuntimeScope {
    if (this.disposing) throw new Error('CLI runtime coordinator is disposed.')
    const scope = new HostCliRuntimeScope(this.workspace, (disposedScope) => this.scopes.delete(disposedScope))
    this.scopes.add(scope)
    return scope
  }

  subscribeToRunSummaries(callback: CliConversationRunSummarySubscriber): () => void {
    return this.workspace.subscribeToRunSummaries(callback)
  }

  getRunState(conversationId: string): CliRuntimeRunState | undefined {
    return this.workspace.getRunState(conversationId)
  }

  dispose(): Promise<void> {
    this.disposing = true
    this.disposePromise ??= this.disposeScopes()
    return this.disposePromise
  }

  private async disposeScopes(): Promise<void> {
    const results = await Promise.allSettled([...[...this.scopes].map((scope) => scope.dispose()), this.workspace.dispose()])
    const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')
    if (failure) throw failure.reason
  }
}

export const createCliRuntimeCoordinator = async (options: CliRuntimeCoordinatorOptions): Promise<CliRuntimeCoordinator> => {
  const factories = await (options.loadRuntimeFactories ?? defaultLoadRuntimeFactories)({
    host: options.host,
    topos: options.topos,
    vaultPath: options.host.vaultPath,
    getClaudeRuntimeOptions: options.getClaudeRuntimeOptions,
    getCodexRuntimeOptions: options.getCodexRuntimeOptions,
  })
  return new HostCliRuntimeCoordinator(options, factories)
}
