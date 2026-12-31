import type { CliConversationSnapshot } from '../core/cli-runtime/conversation.ts'
import type { ConversationCalls, ConversationTarget } from '../shared/remote.ts'
import { diffSnapshot, type SnapshotPatch } from '../shared/snapshot-patch.ts'
import type { CliRuntimeCoordinator, CliRuntimeScope } from './cli-runtime/coordinator.ts'

type Controller = ReturnType<CliRuntimeScope['createConversationRuntime']>

interface Handle {
  scope: CliRuntimeScope
  controller: Controller
  /** What the client has. */
  sent: CliConversationSnapshot
  timer?: ReturnType<typeof setTimeout>
  /** Ends the handle, unless someone listens again before. */
  expiry?: ReturnType<typeof setTimeout>
  staged?: ReturnType<Controller['stageTurn']>
  stop: () => void
}

/** Tokens arriving within this many milliseconds travel together. */
const PATCH_DELAY = 16
/** How long a view may be away, reloading or reconnecting, before its handle ends. */
const ABSENCE = 30_000

/** The conversations open in some view, each view with a handle of its own. */
export class ConversationHandles {
  private readonly handles = new Map<string, Handle>()

  constructor(
    private readonly coordinator: CliRuntimeCoordinator,
    private readonly publish: (id: string, patch: SnapshotPatch) => void,
  ) {}

  open(id: string, target: ConversationTarget): CliConversationSnapshot {
    this.close(id)
    const scope = this.coordinator.createScope()
    const controller =
      'ref' in target
        ? scope.selectConversationSession(target.ref)
        : scope.createConversationRuntime(target.runtimeId, target.profileId, target.surfaceId)
    const handle: Handle = {
      scope,
      controller,
      sent: controller.getSnapshot(),
      stop: controller.subscribe(() => {
        handle.timer ??= setTimeout(() => this.flush(id), PATCH_DELAY)
      }),
    }
    this.handles.set(id, handle)
    return handle.sent
  }

  current(id: string): CliConversationSnapshot | null {
    const handle = this.handles.get(id)
    if (!handle) return null
    this.watched(id)
    clearTimeout(handle.timer)
    handle.timer = undefined
    handle.sent = handle.controller.getSnapshot()
    return handle.sent
  }

  close(id: string): void {
    const handle = this.handles.get(id)
    if (!handle) return
    this.handles.delete(id)
    clearTimeout(handle.timer)
    clearTimeout(handle.expiry)
    handle.stop()
    void handle.scope.dispose()
  }

  watched(id: string): void {
    clearTimeout(this.handles.get(id)?.expiry)
  }

  /** Nobody listens to the handle for the moment. */
  unwatched(id: string): void {
    const handle = this.handles.get(id)
    if (!handle) return
    clearTimeout(handle.expiry)
    handle.expiry = setTimeout(() => this.close(id), ABSENCE)
  }

  /**
   * Do `method`, and answer once the client has its outcome: the patch goes
   * out before the answer, over the same connection.
   */
  async call(id: string, method: keyof ConversationCalls, args: unknown[]): Promise<unknown> {
    const handle = this.handles.get(id)
    if (!handle) throw new Error('This conversation is no longer open.')
    if (!Object.hasOwn(CALLS, method)) throw new Error(`Unknown conversation call: ${method}`)
    try {
      const run = CALLS[method] as (handle: Handle, ...args: unknown[]) => unknown
      return await run(handle, ...args)
    } finally {
      this.flush(id)
    }
  }

  dispose(): void {
    for (const id of [...this.handles.keys()]) this.close(id)
  }

  private flush(id: string): void {
    const handle = this.handles.get(id)
    if (!handle) return
    clearTimeout(handle.timer)
    handle.timer = undefined
    const next = handle.controller.getSnapshot()
    const patch = diffSnapshot(handle.sent, next)
    handle.sent = next
    if (patch) this.publish(id, patch)
  }
}

const CALLS: { [K in keyof ConversationCalls]: (handle: Handle, ...args: Parameters<ConversationCalls[K]>) => unknown } = {
  bindConversation: ({ controller }, id) => controller.bindConversation(id),
  resetSession: ({ controller }, surfaceId) => controller.resetSession(surfaceId),
  hydrateSession: async ({ controller, scope }, ref) =>
    (await controller.hydrateSession(ref, (messages) => scope.sessionService.restoreSessionOverlay(ref, messages)))?.ref ?? null,
  ensureReady: ({ controller }, configuration) => controller.ensureReady(configuration),
  stageTurn: (handle, message) => {
    handle.staged = handle.controller.stageTurn(message)
  },
  rejectStagedTurn: ({ controller, staged }, messageId, error) => {
    if (staged?.userMessageId === messageId) controller.rejectStagedTurn(staged, new Error(error))
  },
  sendTurn: ({ controller }, turn) => controller.sendTurn(turn),
  rewriteTurn: ({ controller }, turn) => controller.rewriteTurn(turn),
  cancel: ({ controller }) => controller.cancel(),
  compact: ({ controller }) => controller.compact(),
  stageConfiguration: ({ controller }, update) => {
    controller.stageConfiguration(update)
  },
  updateConfiguration: async ({ controller }, update) => (await controller.updateConfiguration(update)) ?? null,
  updatePermissionProfile: ({ controller }, update) => controller.updatePermissionProfile(update),
  reloadPlugins: ({ controller }) => controller.reloadPlugins(),
  listSkills: ({ controller }) => controller.listSkills(),
  mcpServerStatus: ({ controller }) => controller.mcpServerStatus(),
  toggleMcpServer: ({ controller }, name, enabled) => controller.toggleMcpServer(name, enabled),
  reconnectMcpServer: ({ controller }, name) => controller.reconnectMcpServer(name),
}
