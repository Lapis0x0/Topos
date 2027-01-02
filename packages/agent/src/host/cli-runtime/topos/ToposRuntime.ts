import { Agent, type AgentEvent } from '@earendil-works/pi-agent-core'
import {
  type Api,
  type AssistantMessage,
  type Model,
  type ModelThinkingLevel,
  clampThinkingLevel,
  contentText,
  getSupportedThinkingLevels,
  isContextOverflow,
  isRetryableAssistantError,
  retryDelayMs,
} from '@earendil-works/pi-ai'
import type { FileSystem } from '@topos/core/host'
import { type Assistant, type AssistantSettings, findAssistant } from '../../../core/assistants/types.ts'
import { toolSwitch } from '../../../core/assistants/tools.ts'
import type { CliHost } from '../../../core/cli-runtime/cli-host.ts'
import type {
  CliApprovalDecision,
  CliApprovalResponse,
  CliPermissionProfileUpdate,
  CliQuestionResponse,
  CliRewriteTurnInput,
  CliRuntime,
  CliRuntimeConfiguration,
  CliRuntimeConfigurationUpdate,
  CliRuntimeEvent,
  CliRuntimeEventListener,
  CliRuntimeMcpServerStatus,
  CliRuntimeModel,
  CliRuntimeReadyInput,
  CliRuntimeSkill,
  CliSessionHydration,
  CliSessionRef,
  CliTurnInput,
} from '../../../core/cli-runtime/types.ts'
import { buildFileChangeRowsFromTexts } from '../../../core/tools/file-change-rows.ts'
import type { ChatToolMessage } from '../../../types/chat.ts'
import type { ResponseUsage } from '../../../types/llm/response.ts'
import { isReasoningLevelString } from '../../../types/reasoning.ts'
import { type FileChangeRows, type ToolCallResponse, ToolCallResponseStatus } from '../../../types/tool-call.types.ts'
import { createToolEditSummary } from '../../../utils/chat/editSummary.ts'
import { conversationTools } from './ask-tools.ts'
import { bashTool } from './bash-tool.ts'
import { compactSession } from './compaction.ts'
import { fileTools } from './file-tools.ts'
import { ASK_MODE, type ToolCall, ToolGate } from './gate.ts'
import { IDENTITY } from './identity.ts'
import {
  type KeptDetails,
  assistantMessage,
  toChatHistory,
  toChatUsage,
  toUserContent,
  toolMessageId,
  toolRequest,
  toolResponse,
} from './messages.ts'
import type { HostModels } from './models.ts'
import { buildSystemPrompt, renderSelectedSkills } from './prompt.ts'
import { Session } from './session.ts'
import { enabledSkills, loadSkills } from './skills.ts'
import { type ToolDetails, type ToposTool, toAgentTool } from './tool.ts'

/** What the agent needs of the app, besides what every CLI does. */
export interface ToposServices {
  fs: FileSystem
  models: HostModels
  settings(): Promise<AssistantSettings>
  /** The tools that are not its own: the app's, the web's and those of MCP servers. */
  tools(settings: AssistantSettings): Promise<ToposTool[]>
  mcp: {
    status(): Promise<CliRuntimeMcpServerStatus[]>
    toggle(name: string, enabled: boolean): Promise<void>
    reconnect(name: string): Promise<void>
  }
}

const RETRY = { baseDelayMs: 2000, maxAgentDelayMs: 30_000 }
const MAX_RETRIES = 3

type Turn = {
  abort: AbortController
  /** Settles when the turn is over and kept. */
  done: Promise<void>
}

/**
 * The agent that comes with Topos: pi's loop (`pi-agent-core`) inside the
 * host, on the models of `ctx.models`. One instance is one conversation, as
 * with the CLIs. The session is Topos's own; nothing of a pi the person may
 * have installed is read or written.
 */
export class ToposRuntime implements CliRuntime {
  readonly runtimeId = 'topos'
  private readonly listeners = new Set<CliRuntimeEventListener>()
  private readonly ownTools: ToposTool[]
  /** Every tool of the current turn, by name. */
  private tools = new Map<string, ToposTool>()
  private readonly gate = new ToolGate(
    (name) => this.tools.get(name),
    (call, signal) => this.askApproval(call, signal),
  )
  private session: Session | null = null
  private bound = false
  private disposed = false
  private turn: Turn | null = null
  private modelId: string | null = null
  private reasoningEffort: string | null = null
  private contextTokens = 0

  /** The calls of the answer being worked on, as the chat shows them. */
  private card: ChatToolMessage | null = null
  private readonly approvals = new Map<string, (decision: CliApprovalDecision) => void>()
  private readonly questions = new Map<string, (answer: unknown) => void>()
  private readonly rejected = new Set<string>()

  constructor(
    private readonly host: CliHost,
    private readonly services: ToposServices,
    private readonly assistantId: string | undefined,
  ) {
    this.ownTools = [
      ...fileTools({ fs: services.fs, vault: host.vaultPath }),
      bashTool(host.vaultPath),
      ...conversationTools((callId, signal) => this.askQuestions(callId, signal)),
    ]
  }

  // --- the conversation ---

  async ensureReady({ sessionRef }: CliRuntimeReadyInput): Promise<void> {
    if (!sessionRef) {
      if (this.bound) this.session = null
      this.session ??= Session.create(this.host.files)
      this.bound = false
      return
    }
    if (this.session?.id !== sessionRef.nativeSessionId) await this.load(sessionRef)
    this.bind()
  }

  async openSession(ref: CliSessionRef): Promise<CliSessionHydration> {
    const session = this.session?.id === ref.nativeSessionId ? this.session : await this.load(ref)
    return { ref, ...toChatHistory(session.entries) }
  }

  private async load(ref: CliSessionRef): Promise<Session> {
    this.session = await Session.open(this.host.files, ref.nativeSessionId)
    const last = this.session.entries.findLast((entry) => entry.type === 'message' && entry.message.role === 'assistant')
    if (last?.type === 'message' && last.message.role === 'assistant') {
      this.modelId = `${last.message.provider}/${last.message.model}`
      this.contextTokens = promptTokens(last.message)
    }
    return this.session
  }

  private bind(): void {
    this.bound = true
    this.emit({
      type: 'session_bound',
      ref: {
        runtimeId: this.runtimeId,
        nativeSessionId: this.session!.id,
        ...(this.assistantId ? { profileId: this.assistantId } : {}),
      },
    })
    if (this.contextTokens > 0) this.emitContextUsage()
  }

  async sendTurn(input: CliTurnInput): Promise<void> {
    this.assertUsable()
    if (!this.session) throw new Error('The conversation is not open.')
    if (this.turn) throw new Error('The agent is still at work.')
    const abort = new AbortController()
    const started = Date.now()
    let accepted = () => {}
    const acceptance = new Promise<void>((done) => (accepted = done))
    const work = this.runTurn(input, abort.signal, accepted)
      .then(
        (state) => ({ state }) as const,
        (error: unknown) =>
          abort.signal.aborted
            ? ({ state: 'aborted' } as const)
            : ({ state: 'error', error: error instanceof Error ? error.message : String(error) } as const),
      )
      .then((end) => {
        this.turn = null
        this.card = null
        this.emit({ type: 'turn_metrics', durationMs: Date.now() - started })
        this.emit({ type: 'run_state', ...end })
        accepted()
      })
    this.turn = { abort, done: work }
    this.emit({ type: 'run_state', state: 'running' })
    await acceptance
  }

  async rewriteTurn(input: CliRewriteTurnInput): Promise<void> {
    if (!this.session) throw new Error('The conversation is not open.')
    if (this.turn) throw new Error('The agent is still at work.')
    await this.session.cutFrom(input.sourceUserMessageId)
    await this.sendTurn(input)
  }

  /** What is started after it was disposed of would be stopped by nobody. */
  private assertUsable(): void {
    if (this.disposed) throw new Error('The agent has been stopped.')
  }

  async cancel(): Promise<void> {
    this.turn?.abort.abort()
    await this.turn?.done
  }

  async compact(): Promise<void> {
    if (!this.session) throw new Error('The conversation is not open.')
    if (this.turn) throw new Error('The agent is still at work.')
    const abort = new AbortController()
    const { assistant } = await this.assistant()
    this.assertUsable()
    const work = this.compactNow(this.modelFor(assistant), abort.signal, 0)
    this.turn = { abort, done: work.then(undefined, () => {}).then(() => void (this.turn = null)) }
    await work
  }

  setSessionTitle = async (): Promise<void> => {} // the list of conversations keeps it

  async dispose(): Promise<void> {
    this.disposed = true
    await this.cancel()
    this.listeners.clear()
  }

  subscribe(listener: CliRuntimeEventListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(event: CliRuntimeEvent): void {
    for (const listener of this.listeners) listener(event)
  }

  // --- a turn ---

  private async runTurn(input: CliTurnInput, signal: AbortSignal, accepted: () => void): Promise<'completed' | 'aborted'> {
    const session = this.session!
    const { settings, assistant } = await this.assistant()
    const content = toUserContent(input.content)
    const picked = input.selectedSkills?.length ? await this.readSkills(input.selectedSkills) : null
    await session.add({
      type: 'message',
      id: input.userMessageId ?? crypto.randomUUID(),
      message: {
        role: 'user',
        content: picked ? withSkills(picked, content) : content,
        timestamp: Date.now(),
      },
    })
    if (!this.bound) this.bind()
    accepted()

    await this.services.models.settled()
    const model = this.modelFor(assistant)
    if (!(await this.services.models.pi.checkAuth(model.provider))) throw new Error(NO_KEY)
    const { enabled, threshold } = settings.compaction
    const full = () => enabled && this.contextTokens > model.contextWindow * threshold
    if (full()) await this.compactNow(model, signal)

    this.tools = await this.selectTools(assistant, settings)
    let usage: ResponseUsage | null = null
    let retries = 0
    let madeRoom = false
    while (true) {
      const end = await this.runAgent(session, { assistant, settings, model, signal, full }, (used) => {
        usage = usage ? addUsage(usage, used) : used
        this.emit({ type: 'turn_metrics', usage })
      })
      if (signal.aborted) return 'aborted'
      if (end.reason === 'full') {
        await this.compactNow(model, signal)
        continue
      }
      const { entryId, message } = end
      if (message.stopReason === 'aborted') return 'aborted'
      const overflow = isContextOverflow(message, model.contextWindow)
      if (message.stopReason !== 'error' && !overflow) return 'completed'
      const again = overflow ? !madeRoom : isRetryableAssistantError(message) && retries < MAX_RETRIES
      if (!again) throw new Error(message.errorMessage || 'The model stopped with an error.')
      // the answer that failed is taken back, and asked for again
      await session.cutFrom(entryId)
      this.emit({ type: 'message_remove', messageId: entryId })
      if (overflow) {
        madeRoom = true
        await this.compactNow(model, signal)
      } else await sleep(retryDelayMs(RETRY, ++retries), signal)
    }
  }

  /** pi's loop from the session as it is now, until the model has nothing left to do or the context is full. */
  private async runAgent(
    session: Session,
    {
      assistant,
      settings,
      model,
      signal,
      full,
    }: { assistant: Assistant; settings: AssistantSettings; model: Model<Api>; signal: AbortSignal; full: () => boolean },
    onUsage: (usage: ResponseUsage) => void,
  ): Promise<{ reason: 'full' } | { reason: 'end'; entryId: string; message: AssistantMessage }> {
    let isFull = false
    let last: { entryId: string; message: AssistantMessage } | null = null
    let entryId = ''
    const agent = new Agent({
      initialState: {
        systemPrompt: await buildSystemPrompt({
          fs: this.services.fs,
          vault: this.host.vaultPath,
          assistant,
          settings,
          askMode: this.gate.profile.mode === 'ask',
        }),
        model,
        thinkingLevel: clampThinkingLevel(model, (this.reasoningEffort ?? 'medium') as ModelThinkingLevel),
        tools: [...this.tools.values()].map(toAgentTool),
        messages: session.context(),
      },
      streamFn: (model, context, options) => this.services.models.pi.streamSimple(model, context, options),
      identity: IDENTITY,
      sessionId: session.id,
      beforeToolCall: this.gate.check,
      missingToolError: ({ name }) => (this.gate.profile.mode === 'ask' ? `There is no tool ${name} here. ${ASK_MODE}` : undefined),
      afterToolCall: async ({ toolCall, result }) => ({ details: await this.keep(toolCall.id, result.details as ToolDetails) }),
      finishTurn: ({ message, toolResults }) => {
        if (toolResults.length === 0 || message.stopReason === 'error' || message.stopReason === 'aborted' || !full()) return undefined
        isFull = true
        return { action: 'end' }
      },
    })
    const stop = () => agent.abort()
    signal.addEventListener('abort', stop, { once: true })
    agent.subscribe(async (event: AgentEvent) => {
      if (event.type === 'message_start' && event.message.role === 'assistant') {
        entryId = crypto.randomUUID()
        this.card = null
      }
      if (event.type === 'message_update' && event.message.role === 'assistant') {
        this.emit({ type: 'message_upsert', message: assistantMessage(entryId, event.message, true) })
      }
      if (event.type === 'message_end' && event.message.role === 'assistant') {
        const { message } = event
        last = { entryId, message }
        if (message.stopReason !== 'error' || message.content.length > 0) {
          this.emit({ type: 'message_upsert', message: assistantMessage(entryId, message, false) })
        }
        await session.add({ type: 'message', id: entryId, message })
        if (message.stopReason !== 'error' && message.stopReason !== 'aborted') {
          this.contextTokens = promptTokens(message) + message.usage.output
          onUsage(toChatUsage(message.usage))
          this.emitContextUsage(model, message)
        }
      }
      if (event.type === 'message_end' && event.message.role === 'toolResult') {
        await session.add({ type: 'message', id: crypto.randomUUID(), message: event.message })
      }
      if (event.type === 'tool_execution_start') {
        this.showCall(entryId, event.toolCallId, event.toolName, event.args, { status: ToolCallResponseStatus.Running })
      }
      if (event.type === 'tool_execution_end') {
        const rejected = this.rejected.delete(event.toolCallId)
        const details = { ...(event.result.details as KeptDetails | undefined), ...(rejected ? { rejected } : {}) }
        // what the session keeps is this same object
        event.result.details = details
        const call = this.card?.toolCalls.find(({ request }) => request.id === event.toolCallId)
        const fileChanges = details.fileChanges ?? call?.request.metadata?.fileChangeRows
        this.showCall(
          entryId,
          event.toolCallId,
          event.toolName,
          call?.request.arguments?.kind === 'complete' ? call.request.arguments.value : {},
          signal.aborted
            ? { status: ToolCallResponseStatus.Aborted }
            : toolResponse(contentText(event.result.content), event.isError, details),
          fileChanges,
        )
      }
    })
    try {
      await agent.continue()
    } finally {
      signal.removeEventListener('abort', stop)
    }
    if (isFull) return { reason: 'full' }
    if (!last) throw new Error(agent.state.errorMessage ?? 'The model gave no answer.')
    return { reason: 'end', ...(last as { entryId: string; message: AssistantMessage }) }
  }

  private async compactNow(model: Model<Api>, signal: AbortSignal, keep?: number): Promise<void> {
    this.emit({ type: 'compaction_state', isCompacting: true })
    try {
      const entry = await compactSession(this.session!, {
        models: this.services.models.pi,
        model,
        signal,
        tokensBefore: this.contextTokens,
        ...(keep === undefined ? {} : { keep }),
      })
      // how full it is now is known with the next answer
      this.contextTokens = 0
      if (entry) this.emit({ type: 'compaction_boundary', boundary: { id: entry.id, preTokens: entry.tokensBefore } })
    } finally {
      this.emit({ type: 'compaction_state', isCompacting: false })
    }
  }

  private emitContextUsage(model?: Model<Api>, message?: AssistantMessage): void {
    const known = model ?? (this.modelId ? this.findModel(this.modelId) : undefined)
    const prompt = message ? promptTokens(message) : this.contextTokens
    this.emit({
      type: 'context_usage',
      usage: {
        promptTokens: prompt,
        maxContextTokens: known?.contextWindow ?? null,
        ...(message?.usage.cacheRead ? { cacheHitRate: message.usage.cacheRead / prompt } : {}),
      },
    })
  }

  // --- tools ---

  private async selectTools(assistant: Assistant, settings: AssistantSettings): Promise<Map<string, ToposTool>> {
    const off = new Set([...settings.disabledTools, ...(assistant.disabledTools ?? [])])
    const inAskMode = this.gate.profile.mode === 'ask'
    const tools = new Map<string, ToposTool>()
    for (const tool of [...this.ownTools, ...(await this.services.tools(settings))]) {
      if (off.has(toolSwitch(tool.name)) || tools.has(tool.name) || (inAskMode && !tool.onlyLooks)) continue
      tools.set(tool.name, tool)
    }
    return tools
  }

  private showCall(
    assistantId: string,
    id: string,
    name: string,
    input: unknown,
    response: ToolCallResponse,
    fileChanges?: FileChangeRows[],
  ): void {
    const call = { request: toolRequest(id, name, input, fileChanges), response }
    const calls = this.card?.toolCalls ?? []
    this.card = {
      role: 'tool',
      id: toolMessageId(assistantId),
      toolCalls: calls.some(({ request }) => request.id === id)
        ? calls.map((known) => (known.request.id === id ? call : known))
        : [...calls, call],
    }
    this.emit({ type: 'message_upsert', message: this.card })
  }

  private settle(id: string, response: ToolCallResponse): ToolCallResponse {
    if (this.card) {
      this.card = {
        ...this.card,
        toolCalls: this.card.toolCalls.map((call) => (call.request.id === id ? { ...call, response } : call)),
      }
    }
    return response
  }

  /** What a tool did goes to the notes it changed; the session keeps what the chat shows of it. */
  private async keep(callId: string, details: ToolDetails | undefined): Promise<KeptDetails> {
    const edits = details?.edits ?? []
    for (const edit of edits) await this.host.recordEdit(edit)
    const summaries = edits.flatMap(
      ({ path, beforeContent, afterContent }) =>
        createToolEditSummary({
          path,
          beforeContent: beforeContent ?? '',
          afterContent,
          beforeExists: beforeContent !== null,
          reviewRoundId: callId,
        }) ?? [],
    )
    const files = summaries.flatMap((summary) => summary.files.map((file) => ({ ...file, undoStatus: 'unavailable' as const })))
    return {
      ...(details?.display ? { display: details.display } : {}),
      ...(edits.length
        ? {
            fileChanges: edits.map(({ path, beforeContent, afterContent }) =>
              buildFileChangeRowsFromTexts(path, beforeContent ?? '', afterContent),
            ),
          }
        : {}),
      ...(files.length
        ? {
            editSummary: {
              files,
              totalFiles: files.length,
              totalAddedLines: files.reduce((sum, file) => sum + file.addedLines, 0),
              totalRemovedLines: files.reduce((sum, file) => sum + file.removedLines, 0),
              undoStatus: 'unavailable',
            },
          }
        : {}),
    }
  }

  private async askApproval({ id, name, input }: ToolCall, signal: AbortSignal | undefined): Promise<CliApprovalDecision | null> {
    // a change that cannot be made is not worth a question: it fails here, before one is asked
    const preview = await this.tools.get(name)?.preview?.(input)
    const assistantId = this.card!.id.slice(0, -toolMessageId('').length)
    this.showCall(assistantId, id, name, input, { status: ToolCallResponseStatus.PendingApproval }, preview ? [preview] : undefined)
    return waitFor(this.approvals, id, signal)
  }

  private askQuestions(callId: string, signal: AbortSignal): Promise<unknown> {
    const call = this.card!.toolCalls.find(({ request }) => request.id === callId)!
    this.card = {
      ...this.card!,
      toolCalls: this.card!.toolCalls.map((known) =>
        known === call ? { ...call, response: { status: ToolCallResponseStatus.AwaitingUserInput } } : known,
      ),
    }
    this.emit({ type: 'message_upsert', message: this.card })
    return waitFor(this.questions, callId, signal)
  }

  async respondApproval({ requestId, decision }: CliApprovalResponse): Promise<ToolCallResponse | null> {
    const answer = this.approvals.get(requestId)
    if (!answer) return null
    this.approvals.delete(requestId)
    if (decision === 'reject') this.rejected.add(requestId)
    answer(decision)
    return this.settle(requestId, { status: decision === 'reject' ? ToolCallResponseStatus.Rejected : ToolCallResponseStatus.Running })
  }

  async respondQuestion({ requestId, answer: given }: CliQuestionResponse): Promise<ToolCallResponse | null> {
    const answer = this.questions.get(requestId)
    if (!answer) return null
    this.questions.delete(requestId)
    answer(given)
    return this.settle(requestId, { status: given === null ? ToolCallResponseStatus.Aborted : ToolCallResponseStatus.Running })
  }

  updatePermissionProfile = async (update: CliPermissionProfileUpdate): Promise<void> => {
    this.gate.profile = update
  }

  // --- models ---

  async listModels(): Promise<CliRuntimeModel[]> {
    await this.services.models.settled()
    const fallback = this.services.models.resolve('chat')
    const { pi } = this.services.models
    const models = (await this.services.models.chosen()).flatMap(({ provider, model }) => pi.getModel(provider, model) ?? [])
    return models.map((model) => ({
      id: `${model.provider}/${model.id}`,
      label: model.name || model.id,
      group: pi.getProvider(model.provider)?.name ?? model.provider,
      reasoningEfforts: model.reasoning
        ? getSupportedThinkingLevels(model).flatMap((id) => (isReasoningLevelString(id) ? [{ id }] : []))
        : [],
      ...(fallback?.provider === model.provider && fallback.model === model.id ? { isDefault: true } : {}),
    }))
  }

  async getConfiguration(): Promise<CliRuntimeConfiguration> {
    const { settings } = await this.assistant()
    const models = await this.listModels()
    const chosen = [this.modelId, findAssistant(settings, this.assistantId).modelId].find((id) => id && this.findModel(id))
    const fallback = this.services.models.resolve('chat')
    return {
      models,
      modelId: chosen ?? (fallback ? `${fallback.provider}/${fallback.model}` : null),
      reasoningEffort: this.reasoningEffort,
    }
  }

  async updateConfiguration(update: CliRuntimeConfigurationUpdate): Promise<CliRuntimeConfiguration> {
    if (update.modelId !== undefined) this.modelId = update.modelId
    if (update.reasoningEffort !== undefined) this.reasoningEffort = update.reasoningEffort
    return this.getConfiguration()
  }

  private findModel(id: string): Model<Api> | undefined {
    const slash = id.indexOf('/')
    return this.services.models.pi.getModel(id.slice(0, slash), id.slice(slash + 1))
  }

  /** The conversation's model, else the assistant's, else the default one; one that is gone is passed over. */
  private modelFor(assistant: Assistant): Model<Api> {
    const fallback = this.services.models.resolve('chat')
    for (const id of [this.modelId, assistant.modelId, fallback && `${fallback.provider}/${fallback.model}`]) {
      const model = id ? this.findModel(id) : undefined
      if (model) return model
    }
    throw new Error(NO_MODEL)
  }

  // --- what the assistant is set to ---

  private async assistant(): Promise<{ settings: AssistantSettings; assistant: Assistant }> {
    const settings = await this.services.settings()
    return { settings, assistant: findAssistant(settings, this.assistantId) }
  }

  async listSkills(): Promise<CliRuntimeSkill[]> {
    const { settings, assistant } = await this.assistant()
    return enabledSkills(await loadSkills(this.services.fs), assistant, settings).map(({ name, description, path }) => ({
      name,
      description,
      path,
    }))
  }

  private async readSkills(picked: readonly CliRuntimeSkill[]): Promise<string> {
    const skills = await loadSkills(this.services.fs)
    return renderSelectedSkills(skills.filter(({ name }) => picked.some((skill) => skill.name === name)))
  }

  mcpServerStatus = () => this.services.mcp.status()
  toggleMcpServer = (name: string, enabled: boolean) => this.services.mcp.toggle(name, enabled)
  reconnectMcpServer = (name: string) => this.services.mcp.reconnect(name)
}

const withSkills = (skills: string, content: ReturnType<typeof toUserContent>): ReturnType<typeof toUserContent> => [
  { type: 'text', text: skills },
  ...(typeof content === 'string' ? [{ type: 'text' as const, text: content }] : content),
]

/** The chat shows a way to set one up in place of this text. */
export const NO_MODEL = 'NO_MODEL: No model is set up yet. Add a provider and a model in Settings.'
const NO_KEY = 'NO_KEY: The provider of this model has no key on this machine. Add it in Settings.'

/** How much of the context window an answer was given: everything before it, cached or not. */
const promptTokens = ({ usage }: AssistantMessage) => usage.input + usage.cacheRead + usage.cacheWrite

const addUsage = (a: ResponseUsage, b: ResponseUsage): ResponseUsage => ({
  prompt_tokens: a.prompt_tokens + b.prompt_tokens,
  completion_tokens: a.completion_tokens + b.completion_tokens,
  total_tokens: a.total_tokens + b.total_tokens,
  cache_read_input_tokens: (a.cache_read_input_tokens ?? 0) + (b.cache_read_input_tokens ?? 0),
  cache_creation_input_tokens: (a.cache_creation_input_tokens ?? 0) + (b.cache_creation_input_tokens ?? 0),
})

/** Waits for the person to answer, `null` once the run is stopped. */
function waitFor<T>(waiting: Map<string, (answer: T) => void>, id: string, signal: AbortSignal | undefined): Promise<T | null> {
  if (signal?.aborted) return Promise.resolve(null)
  return new Promise((done) => {
    const stop = () => {
      waiting.delete(id)
      done(null)
    }
    signal?.addEventListener('abort', stop, { once: true })
    waiting.set(id, (answer) => {
      signal?.removeEventListener('abort', stop)
      done(answer)
    })
  })
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(done, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        done()
      },
      { once: true },
    )
  })
}
