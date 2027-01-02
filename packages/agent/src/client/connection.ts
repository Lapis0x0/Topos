import { setOwnTools } from '../core/cli-runtime/own-tools.ts'
import type { Context } from '@topos/cordis'
import type {} from '@topos/core/client'
import type { CliConversationRunSummary, CliModelCatalogSnapshot } from '../core/cli-runtime/conversation.ts'
import type { CliRuntimeId, CliSessionRef } from '../core/cli-runtime/types.ts'
import { ConversationPreferencesStore } from '../core/conversations/preferences-store.ts'
import { patchEntry, type ConversationEntry, type ConversationPatch } from '../core/conversations/types.ts'
import type { ChatSettings } from '../settings/settings.ts'
import type { AgentEvents, AgentRemoteApi, CliInstallation } from '../shared/remote.ts'
import type { SnapshotPatch } from '../shared/snapshot-patch.ts'

/** A value of the host, kept up to date for React. */
export class Followed<T> {
  private readonly listeners = new Set<() => void>()

  constructor(private value: T) {}

  getSnapshot = (): T => this.value

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  set(value: T): void {
    this.value = value
    for (const listener of [...this.listeners]) listener()
  }
}

/** The chat's line to the host: its calls, and what the host tells every view. */
export class AgentConnection {
  readonly api: AgentRemoteApi
  readonly models = new Followed<CliModelCatalogSnapshot>(new Map())
  readonly runs = new Followed<readonly CliConversationRunSummary[]>([])
  /** `null` until the list has come. */
  readonly conversations = new Followed<readonly ConversationEntry[] | null>(null)
  readonly vault = new Followed<{ name: string; path: string } | null>(null)
  /** `null` until the CLIs were looked for. */
  readonly installations = new Followed<readonly CliInstallation[] | null>(null)
  /** The agents that can be talked with: Topos's own, and those of `installations` with a path. */
  readonly installed = new Followed<ReadonlySet<CliRuntimeId> | null>(null)
  readonly preferences: ConversationPreferencesStore
  private started = false
  private stopNamingTools?: () => void

  constructor(
    private readonly ctx: Context,
    updateSettings: (updater: (current: ChatSettings) => ChatSettings) => Promise<void>,
  ) {
    this.api = ctx.remote.service('agent')
    this.preferences = new ConversationPreferencesStore({
      entry: (id) => this.conversation(id),
      patch: (id, patch) => this.patchConversations([{ id, patch }]),
      updateSettings,
    })
  }

  /** A conversation of the list as it is now. */
  conversation(id: string): ConversationEntry | undefined {
    return this.conversations.getSnapshot()?.find((entry) => entry.id === id)
  }

  /*
   * What the person does to the list shows at once, within the call: the
   * sidebar draws a dropped row at its new place in the same frame. The
   * host's list follows and is what counts.
   */

  putConversation(entry: ConversationEntry): Promise<void> {
    this.conversations.set([...(this.conversations.getSnapshot() ?? []).filter(({ id }) => id !== entry.id), entry])
    return this.api.putConversation(entry)
  }

  patchConversations(patches: { id: string; patch: ConversationPatch }[]): Promise<void> {
    const byId = new Map(patches.map(({ id, patch }) => [id, patch]))
    this.conversations.set(
      (this.conversations.getSnapshot() ?? []).map((entry) => {
        const patch = byId.get(entry.id)
        return patch ? patchEntry(entry, patch) : entry
      }),
    )
    return this.api.patchConversations(patches)
  }

  /** Put a conversation in the list under the session it is, or note that it was at work again. */
  async touchConversation(id: string, cliSession: CliSessionRef): Promise<void> {
    const now = Date.now()
    if (this.conversation(id)) return this.patchConversations([{ id, patch: { cliSession, updatedAt: now } }])
    await this.putConversation({
      ...this.preferences.get(id),
      id,
      title: '',
      createdAt: now,
      updatedAt: now,
      sortKey: now,
      cliSession,
    })
  }

  removeConversations(ids: string[]): Promise<void> {
    this.conversations.set((this.conversations.getSnapshot() ?? []).filter(({ id }) => !ids.includes(id)))
    return this.api.removeConversations(ids)
  }

  /** Follow which conversations are at work, for the marks outside the chat. */
  followRuns(): void {
    const refresh = () =>
      void this.api.runs().then(
        (runs) => this.runs.set(runs),
        (error: unknown) => this.ctx.logger('agent').warn(error),
      )
    this.ctx.remote.subscribe('agent/runs', (runs) => this.runs.set(runs))
    this.onReconnect(refresh)
    refresh()
  }

  /** Follow the rest of the host. Until a view needs it, nothing is asked: the first call is what loads the CLIs' code there. */
  start(): void {
    if (this.started) return
    this.started = true
    const { remote } = this.ctx
    remote.subscribe('agent/models', (models) => this.models.set(new Map(models)))
    remote.subscribe('agent/conversations', (entries) => this.conversations.set(entries))
    this.onReconnect(() => this.refresh())
    this.refresh()
  }

  subscribe<K extends keyof AgentEvents>(topic: K, listener: (payload: AgentEvents[K]) => void): () => void {
    return this.ctx.remote.subscribe(topic, listener as never)
  }

  onPatch(handle: string, listener: (patch: SnapshotPatch) => void): () => void {
    return this.subscribe(`agent/conversation/${handle}`, listener)
  }

  onReconnect(listener: () => void): () => void {
    return this.ctx.on('remote/status', (status) => {
      if (status === 'open') listener()
    }) as () => void
  }

  /** Look for the CLIs again: one was just installed. */
  async lookForClis(): Promise<void> {
    this.setInstallations(await this.api.installations(true))
  }

  async setCliPath(...args: Parameters<AgentRemoteApi['setCliPath']>): Promise<void> {
    this.setInstallations(await this.api.setCliPath(...args))
  }

  private setInstallations(found: readonly CliInstallation[]): void {
    this.installations.set(found)
    // Topos's own agent is not looked for: it is here
    this.installed.set(new Set<CliRuntimeId>(['topos', ...found.filter(({ path }) => path).map(({ runtimeId }) => runtimeId)]))
  }

  private refresh(): void {
    const { api } = this
    const warn = (error: unknown) => this.ctx.logger('agent').warn(error)
    void api.models().then((models) => this.models.set(new Map(models)), warn)
    void api.tools().then((tools) => {
      setOwnTools(tools)
      const titles = (locale: 'en' | 'zh') => Object.fromEntries(tools.map(({ name, title }) => [`agent.tool.${name}`, title[locale]]))
      this.stopNamingTools?.()
      this.stopNamingTools = this.ctx.i18n.define({ en: titles('en'), zh: titles('zh') })
    }, warn)
    void api.vault().then((vault) => this.vault.set(vault), warn)
    void api.conversations().then((entries) => this.conversations.set(entries), warn)
    void api.installations().then((found) => this.setInstallations(found), warn)
  }
}
