import { type App, notice, type TFile } from '../../platform/app.ts'
import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { v4 as uuidv4 } from 'uuid'

import type { ChatModeSelectValue } from '../../core/agent/chat-mode.ts'
import {
  type ChatRuntimeActions,
  type ChatRuntimeApprovalAction,
  type CliChatMode,
  type CliConversationController,
  type CliConversationSnapshot,
  type CliRuntimeId,
  type CliRuntimeModel,
  type CliRuntimeScope,
  type CliSessionRef,
  type CliTurnConfiguration,
  RUNTIME_CAPABILITIES,
  buildCliEnvironmentContext,
  isFirstCliTurn,
} from '../../core/cli-runtime/index.ts'
import { CLAUDE_EXIT_PLAN_MODE_TOOL } from '../../core/cli-runtime/claude/exitPlanMode.ts'
import type { ConversationPreferencesStore } from '../../core/conversations/preferences-store.ts'
import type { LiteSkillEntry } from '../../core/skills/skills.ts'
import type { ChatSettings } from '../../settings/settings.ts'
import type { ChatUserMessage } from '../../types/chat.ts'
import type { Mentionable } from '../../types/mentionable.ts'
import type { ChatProject } from '../../types/project.types.ts'
import { openAcknowledgement } from '../modals/AcknowledgementModal.tsx'

import {
  type CliChatOperationSnapshot,
  getCliChatOperationCoordinator,
  isCliConversationActive,
  openCliSession,
  prepareCliConversation,
  registerCliConversationProfileId,
  resolveActiveCliConversationSnapshot,
  resolveHermesProfileSwitchAction,
  resolveHermesSessionFallbackUpdate,
  rewriteCliConversationTurn,
  shouldClearAcceptedCliDraft,
  shouldHydrateSeededCliSession,
} from './cliChatIntegration.ts'
import { knowsTime, seesCurrentFile } from './submit-message.ts'
import {
  type PrePlanCliModeMemory,
  normalizeCliModeForRuntime,
  prunePrePlanCliMode,
  readPrePlanCliMode,
  rememberPrePlanCliMode,
  resolveCliModePreference,
  resolveCliRuntimePreference,
  setCliRuntimeDefault,
} from './cliRuntimePreferences.ts'

function useLatestRef<T>(value: T) {
  const ref = useRef(value)
  ref.current = value
  return ref
}

export type UseCliRuntimeOrchestrationParams = {
  app: App
  t: (keyPath: string, fallback?: string) => string
  settings: ChatSettings
  updateSettings: (updater: (current: ChatSettings) => ChatSettings) => Promise<void>
  cliRuntimeScope: CliRuntimeScope
  createOrTouchCliConversation: (conversationId: string, session: CliSessionRef) => Promise<void>

  activeRuntimeId: CliRuntimeId
  initialActiveRuntimeId: CliRuntimeId
  /** The assistant a new conversation starts with. */
  initialProfileId: string | undefined
  activeRuntimeIdRef: MutableRefObject<CliRuntimeId>
  setActiveRuntimeId: Dispatch<SetStateAction<CliRuntimeId>>
  cliModeRequestGenerationRef: MutableRefObject<number>
  prePlanCliModeByConversationRef: PrePlanCliModeMemory
  chatMountedRef: MutableRefObject<boolean>
  seededCliSessionRef: CliSessionRef | null | undefined
  seededCliConversationId: string | null | undefined

  /** Owner of every conversation's preferences, CLI modes included. */
  preferencesStore: ConversationPreferencesStore

  // 输入控制器相关回调
  getLatestInputMessage: () => ChatUserMessage
  replaceInputMessage: (message: ChatUserMessage) => void
  buildNewInputMessage: () => ChatUserMessage
  commitSentSelectionHighlights: (mentionables: Mentionable[]) => void
  inputDraftRevisionRef: MutableRefObject<number>

  // 当前文件上下文：CLI 消息改写时构建环境上下文使用
  activeFile: TFile | null
  /** 当前对话所属的项目，告知 CLI；由项目 hook 在之后求出，故经 getter 读 */
  getConversationProject: () => ChatProject | null
}

/**
 * CLI 运行时编排：controller/操作协调器快照订阅、会话恢复、CLI mode/yolo 偏好、
 * CLI 模型与推理强度、CLI 用户消息改写等。纯 React 状态投影。
 */
export function useCliRuntimeOrchestration({
  app,
  t,
  settings,
  updateSettings,
  cliRuntimeScope,
  createOrTouchCliConversation,
  activeRuntimeId,
  initialActiveRuntimeId,
  initialProfileId,
  activeRuntimeIdRef,
  setActiveRuntimeId,
  cliModeRequestGenerationRef,
  prePlanCliModeByConversationRef,
  chatMountedRef,
  seededCliSessionRef,
  seededCliConversationId,
  preferencesStore,
  getLatestInputMessage,
  replaceInputMessage,
  buildNewInputMessage,
  commitSentSelectionHighlights,
  inputDraftRevisionRef,
  activeFile,
  getConversationProject,
}: UseCliRuntimeOrchestrationParams) {
  const cliPreferenceSettingsRef = useRef(settings)
  useEffect(() => {
    cliPreferenceSettingsRef.current = settings
  }, [settings])

  const syncCliConversationTitle = useCallback(
    (sessionRef: CliSessionRef, title: string) => {
      void cliRuntimeScope.setSessionTitle(sessionRef, title).catch((error: unknown) => {
        console.warn('Failed to name the CLI session', error)
      })
    },
    [cliRuntimeScope],
  )

  const [cliConversationController, setCliConversationController] = useState<CliConversationController>(() => {
    const controller =
      seededCliSessionRef?.runtimeId === initialActiveRuntimeId
        ? cliRuntimeScope.selectConversationSession(seededCliSessionRef)
        : cliRuntimeScope.selectConversationRuntime(initialActiveRuntimeId, initialProfileId)
    if (!seededCliSessionRef && initialProfileId) registerCliConversationProfileId(controller, initialProfileId)
    if (!controller.getSnapshot().sessionRef && !controller.getSnapshot().configuration) {
      controller.stageConfiguration(
        resolveCliRuntimePreference(
          settings,
          initialActiveRuntimeId,
          cliRuntimeScope.getModelCatalogSnapshot().get(initialActiveRuntimeId) ?? [],
        ),
      )
    }
    return controller
  })
  const [cliConversationId, setCliConversationId] = useState<string>(() => seededCliConversationId ?? uuidv4())

  // The CLI mode and trust shown: the shown conversation's choice for the
  // CLI runtime in play, else the runtime's default.
  const subscribeCliPreferences = useCallback(
    (listener: () => void) => preferencesStore.subscribe(cliConversationId, listener),
    [cliConversationId, preferencesStore],
  )
  const cliConversationPreferences = useSyncExternalStore(subscribeCliPreferences, () => preferencesStore.get(cliConversationId))
  const { mode: cliChatMode, yoloEnabled: cliYoloEnabled } = useMemo(
    () => resolveCliModePreference(settings, activeRuntimeId, cliConversationPreferences),
    [cliConversationPreferences, activeRuntimeId, settings],
  )
  const cliPermissionProfileRef = useLatestRef({
    mode: cliChatMode,
    yoloEnabled: cliYoloEnabled,
  })
  // Which assistant or Hermes profile the current conversation is (or will be, once a
  // session binds) tied to. `undefined` means the default profile — the
  // whole feature is designed so a single-profile user never has this
  // state deviate from "undefined", matching `CliSessionRef.profileId`'s
  // own convention. Synced from a resumed session's stored profile on
  // seeded restore / history load (see `setActiveProfileId` below), and
  // set explicitly by `switchProfile`.
  const [activeProfileId, setActiveProfileId] = useState<string | undefined>(() => seededCliSessionRef?.profileId ?? initialProfileId)
  const [cliConversationSnapshot, setCliConversationSnapshot] = useState<CliConversationSnapshot>(() =>
    cliConversationController.getSnapshot(),
  )
  // A CLI run outlives the view that started it, so the controller must know
  // which conversation presents it before background monitoring can locate it.
  useEffect(() => {
    cliConversationController.bindConversation(cliConversationId)
  }, [cliConversationController, cliConversationId])
  useEffect(() => {
    const publishSnapshot = () => setCliConversationSnapshot(cliConversationController.getSnapshot())
    publishSnapshot()
    return cliConversationController.subscribe(publishSnapshot)
  }, [cliConversationController])
  const activeCliConversationSnapshot = resolveActiveCliConversationSnapshot(activeRuntimeId, cliConversationSnapshot)
  const isCliRunActive = isCliConversationActive(activeCliConversationSnapshot)
  const cliOperationCoordinator = useMemo(() => getCliChatOperationCoordinator(cliConversationController), [cliConversationController])
  const [cliOperationSnapshot, setCliOperationSnapshot] = useState<CliChatOperationSnapshot>(() => cliOperationCoordinator.getSnapshot())
  useEffect(() => {
    const publishSnapshot = () => setCliOperationSnapshot(cliOperationCoordinator.getSnapshot())
    publishSnapshot()
    const unsubscribe = cliOperationCoordinator.subscribe(publishSnapshot)
    return () => {
      unsubscribe()
    }
  }, [cliOperationCoordinator])
  const cliSubmissionPending = cliOperationSnapshot.submissionPhase === 'preparing' || cliOperationSnapshot.submissionPhase === 'sending'
  const cliTransitioning = cliOperationSnapshot.isTransitioning === true
  const [cliModelCatalog, setCliModelCatalog] = useState<ReadonlyMap<CliRuntimeId, readonly CliRuntimeModel[]>>(() =>
    cliRuntimeScope.getModelCatalogSnapshot(),
  )
  useEffect(() => {
    const publishCatalog = () => setCliModelCatalog(new Map(cliRuntimeScope.getModelCatalogSnapshot()))
    publishCatalog()
    return cliRuntimeScope.subscribeToModelCatalog(publishCatalog)
  }, [cliRuntimeScope])
  const [cliSkillEntries, setCliSkillEntries] = useState<LiteSkillEntry[]>([])
  // Bumped by `refreshCliSkills` (e.g. after the Claude plugin manager
  // installs/enables/disables a plugin) to force the skills effect below to
  // re-run against the same controller without duplicating its fetch logic.
  const [cliSkillsRefreshTick, setCliSkillsRefreshTick] = useState(0)
  const refreshCliSkills = useCallback(() => {
    setCliSkillsRefreshTick((tick) => tick + 1)
  }, [])
  // An ACP agent advertises its skills after the session binds, and again
  // when they change: each time, the list below is read again.
  const cliSkillsRevision = cliConversationSnapshot.skillsRevision ?? 0
  useEffect(() => {
    if (!RUNTIME_CAPABILITIES[activeRuntimeId].hasNativeSkills) {
      setCliSkillEntries([])
      return
    }
    let cancelled = false
    void (async () => {
      await prepareCliConversation({
        controller: cliConversationController,
        scope: cliRuntimeScope,
        runtimeId: activeRuntimeId,
        settings: cliPreferenceSettingsRef.current,
        permissionProfile: cliPermissionProfileRef.current,
      })
      const skills = await cliConversationController.listSkills()
      if (cancelled) return
      setCliSkillEntries(
        skills.map((skill) => ({
          ...skill,
          mode: 'lazy',
          isReadOnly: true,
        })),
      )
    })().catch((error) => {
      if (cancelled) return
      console.warn('Failed to load native CLI skills', error)
      setCliSkillEntries([])
    })
    return () => {
      cancelled = true
    }
  }, [activeRuntimeId, cliConversationController, cliPermissionProfileRef, cliRuntimeScope, cliSkillsRefreshTick, cliSkillsRevision])
  useEffect(() => {
    const snapshot = cliConversationController.getSnapshot()
    // After reload, hydrate may bind sessionRef before the model catalog is
    // warm enough for stageConfiguration. Keep retrying until configuration
    // exists so the model/reasoning controls are not stuck disabled.
    if (!snapshot.configuration) {
      cliConversationController.stageConfiguration(
        resolveCliRuntimePreference(cliPreferenceSettingsRef.current, activeRuntimeId, cliModelCatalog.get(activeRuntimeId) ?? []),
      )
    }
    // Nothing requested and nothing remembered: ask the runtime itself which
    // model will actually run (pi answers via get_state before any session
    // exists; the shared warm-up instance caches it, so this is a memory read
    // after the catalog warm). Session-scoped runtimes (ACP) simply report
    // no selection here and the picker fills in on bind instead.
    const staged = cliConversationController.getSnapshot().configuration
    if (staged?.modelId != null || snapshot.sessionRef) return
    let cancelled = false
    void cliRuntimeScope
      .getDefaultConfiguration(activeRuntimeId)
      .then((configuration) => {
        if (cancelled || !configuration.modelId) return
        const current = cliConversationController.getSnapshot()
        if (current.configuration?.modelId != null) return
        cliConversationController.stageConfiguration({
          modelId: configuration.modelId,
          ...(configuration.reasoningEffort ? { reasoningEffort: configuration.reasoningEffort } : {}),
        })
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [
    activeRuntimeId,
    cliConversationController,
    cliRuntimeScope,
    cliModelCatalog,
    settings.chatOptions.cliModelIdByRuntime,
    settings.chatOptions.cliReasoningEffortByModel,
  ])
  useEffect(() => {
    void cliRuntimeScope.warmModelCatalog(activeRuntimeId).catch(() => undefined)
  }, [activeRuntimeId, cliRuntimeScope])

  useEffect(() => {
    if (!RUNTIME_CAPABILITIES[activeRuntimeId].needsWarmup) return
    void cliRuntimeScope.warmConversationRuntime(activeRuntimeId).catch(() => undefined)
  }, [activeRuntimeId, cliRuntimeScope])

  const cliSessionRestoreGenerationRef = useRef(0)
  useEffect(() => {
    const seededRef = seededCliSessionRef
    if (!seededRef) return
    const controllerSnapshot = cliConversationController.getSnapshot()
    // A surviving scope/controller is authoritative on ordinary rebuilds.
    // Only a fresh, unbound controller needs one native hydration from seed.
    if (!shouldHydrateSeededCliSession(seededRef, controllerSnapshot)) return

    const generation = ++cliSessionRestoreGenerationRef.current
    void cliOperationCoordinator
      .transition(cliConversationController, async (isCurrent) => {
        const isCurrentRestore = () => isCurrent() && generation === cliSessionRestoreGenerationRef.current && chatMountedRef.current
        const result = await openCliSession({
          scope: cliRuntimeScope,
          ref: seededRef,
          isCurrent: isCurrentRestore,
        })
        try {
          if (!result.hydrated || !isCurrentRestore()) {
            return
          }
          await prepareCliConversation({
            controller: result.controller,
            scope: cliRuntimeScope,
            runtimeId: seededRef.runtimeId,
            settings,
            permissionProfile: cliPermissionProfileRef.current,
          })
          if (!isCurrentRestore()) return
          result.commit()
          const restoredConversationId = seededCliConversationId ?? uuidv4()
          setCliConversationController(result.controller)
          setCliConversationId(restoredConversationId)
          setActiveRuntimeId(seededRef.runtimeId)
          activeRuntimeIdRef.current = seededRef.runtimeId
          // A resumed session's own ref is authoritative on which Hermes
          // profile it lives under — unless a fallback occurred, in the
          // `openSession()` peek above or in `prepareCliConversation()`'s own
          // `ensureReady()` load, because the requested profile no longer
          // resolves (see `AcpCliRuntimeOptions.sessionRecovery`). Either way
          // the *fallback* session is what's actually live and must be
          // reflected in both the header and conversation storage, not the
          // now-dead requested profile — so this reads the controller's
          // settled snapshot, not just the first load, to catch a
          // fallback from either load (see `resolveHermesSessionFallbackUpdate`).
          const fallbackUpdate = resolveHermesSessionFallbackUpdate(seededRef.runtimeId, result.controller.getSnapshot())
          setActiveProfileId(fallbackUpdate ? fallbackUpdate.hermesProfileId : seededRef.profileId)
          if (fallbackUpdate) {
            void createOrTouchCliConversation(restoredConversationId, fallbackUpdate.cliSession).catch((error: unknown) => {
              console.error('Failed to persist Hermes fallback session', error)
            })
          }
          if (result.overlayError) {
            console.warn('Failed to restore CLI conversation metadata', {
              conversationId: seededCliConversationId,
              error: result.overlayError.message,
            })
          }
        } finally {
          result.release()
        }
      })
      .catch((error) => {
        if (generation !== cliSessionRestoreGenerationRef.current || !chatMountedRef.current) {
          return
        }
        notice(
          t('chat.cliSurface.openError', 'Could not open the CLI session: {message}').replace(
            '{message}',
            error instanceof Error ? error.message : String(error),
          ),
        )
      })
    return () => {
      cliSessionRestoreGenerationRef.current += 1
    }
  }, [
    activeRuntimeId,
    activeRuntimeIdRef,
    chatMountedRef,
    cliConversationController,
    cliOperationCoordinator,
    cliPermissionProfileRef,
    cliRuntimeScope,
    createOrTouchCliConversation,
    seededCliConversationId,
    seededCliSessionRef,
    setActiveRuntimeId,
    settings,
    t,
  ])

  const transitionCliSession = useCallback(
    async (action: (isCurrent: () => boolean) => void | Promise<void>): Promise<boolean> => {
      try {
        return await cliOperationCoordinator.transition(cliConversationController, action)
      } catch (error) {
        notice(
          t('chat.cliSurface.transitionError', 'Could not leave the current CLI session: {message}').replace(
            '{message}',
            error instanceof Error ? error.message : String(error),
          ),
        )
        return false
      }
    },
    [cliConversationController, cliOperationCoordinator, t],
  )

  const createFreshCliConversation = useCallback(
    (runtimeId: CliRuntimeId, profileId?: string): CliConversationController => {
      const controller = cliRuntimeScope.createConversationRuntime(runtimeId, profileId)
      if (profileId) registerCliConversationProfileId(controller, profileId)
      setActiveProfileId(profileId)
      controller.stageConfiguration(
        resolveCliRuntimePreference(cliPreferenceSettingsRef.current, runtimeId, cliModelCatalog.get(runtimeId) ?? []),
      )
      const nextCliConversationId = uuidv4()
      setCliConversationController(controller)
      setCliConversationId(nextCliConversationId)
      return controller
    },
    [cliModelCatalog, cliRuntimeScope],
  )

  /**
   * Hermes profile switch from the header selector. Design (not a fallback
   * heuristic — see the feature's spec): an empty conversation (no messages
   * yet) swaps its runtime/controller in place and keeps presenting as the
   * same on-screen conversation, since nothing has been persisted for it
   * yet; a conversation that already has messages instead starts a brand
   * new one under the chosen profile — profiles are separate Hermes
   * memories (separate `HERMES_HOME` directories/session databases), so
   * there is no in-place history migration to perform.
   */
  const switchProfile = useCallback(
    (profileId: string | undefined) => {
      const action = resolveHermesProfileSwitchAction({
        activeRuntimeId,
        requestedProfileId: profileId,
        currentProfileId: activeProfileId,
        hasMessages: (cliConversationController.getSnapshot().messages.length ?? 0) > 0,
      })
      if (action === 'noop') return
      if (action === 'new-conversation') {
        void transitionCliSession((isCurrent) => {
          if (!isCurrent()) return
          createFreshCliConversation(activeRuntimeId, profileId)
        })
        return
      }
      void transitionCliSession((isCurrent) => {
        if (!isCurrent()) return
        const controller = cliRuntimeScope.createConversationRuntime(activeRuntimeId, profileId)
        if (profileId) registerCliConversationProfileId(controller, profileId)
        controller.stageConfiguration(
          resolveCliRuntimePreference(cliPreferenceSettingsRef.current, activeRuntimeId, cliModelCatalog.get(activeRuntimeId) ?? []),
        )
        setCliConversationController(controller)
        setActiveProfileId(profileId)
      })
    },
    [
      activeRuntimeId,
      cliConversationController,
      cliModelCatalog,
      cliRuntimeScope,
      createFreshCliConversation,
      activeProfileId,
      transitionCliSession,
    ],
  )

  const consumeAcceptedCliDraft = useCallback(
    (acceptedDraft: NonNullable<CliChatOperationSnapshot['acceptedDraft']>) => {
      if (cliOperationCoordinator.getSnapshot().acceptedDraft?.token !== acceptedDraft.token) {
        return
      }
      cliOperationCoordinator.acknowledgeAcceptedDraft(acceptedDraft.token)
    },
    [cliOperationCoordinator],
  )
  const consumePresentedCliDraft = useCallback(
    (presentedDraft: NonNullable<CliChatOperationSnapshot['presentedDraft']>) => {
      if (cliOperationCoordinator.getSnapshot().presentedDraft?.token !== presentedDraft.token) {
        return
      }
      cliOperationCoordinator.acknowledgePresentedDraft(presentedDraft.token)
      commitSentSelectionHighlights(presentedDraft.userMessage.mentionables)
      const latestDraft = getLatestInputMessage()
      if (
        shouldClearAcceptedCliDraft({
          acceptedDraft: presentedDraft,
          currentDraft: latestDraft,
          currentDraftRevision: inputDraftRevisionRef.current,
        })
      ) {
        replaceInputMessage(buildNewInputMessage())
      }
    },
    [
      buildNewInputMessage,
      cliOperationCoordinator,
      commitSentSelectionHighlights,
      getLatestInputMessage,
      inputDraftRevisionRef,
      replaceInputMessage,
    ],
  )
  useEffect(() => {
    const acceptedDraft = cliOperationSnapshot.acceptedDraft
    if (acceptedDraft) consumeAcceptedCliDraft(acceptedDraft)
  }, [cliOperationSnapshot.acceptedDraft, consumeAcceptedCliDraft])

  const applyCliModePreference = useCallback(
    async (
      runtimeId: CliRuntimeId,
      preference: { mode: CliChatMode; yoloEnabled: boolean },
      options?: { rememberPrePlan?: boolean },
    ): Promise<void> => {
      const mode = normalizeCliModeForRuntime(runtimeId, preference.mode)
      const yoloEnabled = mode === 'plan' ? false : preference.yoloEnabled
      const generation = ++cliModeRequestGenerationRef.current
      const controller = cliConversationController.getSnapshot().runtimeId === runtimeId ? cliConversationController : null
      try {
        if (controller) {
          await controller.updatePermissionProfile({
            mode,
            yoloEnabled,
          })
        }
      } catch (error) {
        if (generation !== cliModeRequestGenerationRef.current) return
        notice(
          t('chat.cliControls.updateError', '无法更新 CLI 配置：{message}').replace(
            '{message}',
            error instanceof Error ? error.message : String(error),
          ),
        )
        return
      }
      if (generation !== cliModeRequestGenerationRef.current) return

      if (options?.rememberPrePlan && mode === 'plan' && cliChatMode !== 'plan') {
        rememberPrePlanCliMode(prePlanCliModeByConversationRef, cliConversationId, cliYoloEnabled)
      }
      prunePrePlanCliMode(prePlanCliModeByConversationRef, cliConversationId, runtimeId, mode)
      // The shown mode follows from the store, which also saves it with the
      // conversation and makes it the default.
      preferencesStore.setCliMode(cliConversationId, runtimeId, mode, yoloEnabled)
    },
    [
      cliChatMode,
      cliConversationController,
      cliConversationId,
      cliModeRequestGenerationRef,
      cliYoloEnabled,
      preferencesStore,
      prePlanCliModeByConversationRef,
      t,
    ],
  )

  const restoreClaudeAgentMode = useCallback(() => {
    void applyCliModePreference('claude-code', readPrePlanCliMode(prePlanCliModeByConversationRef, cliConversationId))
  }, [applyCliModePreference, cliConversationId, prePlanCliModeByConversationRef])

  const handleCliYoloChange = useCallback(
    (enabled: boolean) => {
      if (cliChatMode === 'plan') return
      if (enabled && !settings.chatOptions.fullAccessWarningConfirmed) {
        openAcknowledgement(app, {
          title: t('chatMode.fullAccessWarning.title', 'Please confirm before enabling YOLO Mode'),
          messages: [
            t(
              'chatMode.fullAccessWarning.description',
              'YOLO Mode auto-approves all tool calls, including file edits and terminal commands. Review the risks before continuing:',
            ),
          ],
          items: [
            activeRuntimeId === 'topos'
              ? t(
                  'chatMode.fullAccessWarning.everything',
                  'Everything runs without asking: file changes, commands and the tools of MCP servers.',
                )
              : t(
                  'chatMode.fullAccessWarning.permission',
                  'Tools run without per-call approval. Dangerous command prefixes are still blocked.',
                ),
            t('chatMode.fullAccessWarning.cost', 'Autonomous runs may consume significant model resources and incur higher costs.'),
            t('chatMode.fullAccessWarning.backup', 'Back up important content in advance to avoid unintended changes.'),
          ],
          checkboxLabel: t('chatMode.fullAccessWarning.checkbox', 'I understand the risks above and accept responsibility for proceeding'),
          cancelText: t('chatMode.fullAccessWarning.cancel', 'Cancel'),
          confirmText: t('chatMode.fullAccessWarning.confirm', 'Continue with YOLO Mode'),
          confirmTone: 'warning',
          onConfirm: () => {
            void applyCliModePreference(activeRuntimeId, {
              mode: 'agent',
              yoloEnabled: true,
            })
            void updateSettings((current) => ({
              ...current,
              chatOptions: {
                ...current.chatOptions,
                fullAccessWarningConfirmed: true,
              },
            })).catch((error: unknown) => {
              console.error('Failed to persist YOLO warning confirmation', error)
            })
          },
        })
        return
      }
      void applyCliModePreference(activeRuntimeId, { mode: 'agent', yoloEnabled: enabled })
    },
    [activeRuntimeId, app, applyCliModePreference, cliChatMode, settings.chatOptions.fullAccessWarningConfirmed, t, updateSettings],
  )

  const handleCliModeSelectChange = useCallback(
    (nextMode: ChatModeSelectValue) => {
      if (RUNTIME_CAPABILITIES[activeRuntimeId].supportsAskMode) {
        if (nextMode === 'agent-yolo') handleCliYoloChange(true)
        else void applyCliModePreference(activeRuntimeId, { mode: nextMode, yoloEnabled: false })
        return
      }
      if (nextMode === 'agent-yolo') return
      if (activeRuntimeId === 'claude-code' && cliChatMode === 'plan' && nextMode === 'agent') {
        restoreClaudeAgentMode()
        return
      }
      void applyCliModePreference(
        activeRuntimeId,
        {
          mode: nextMode,
          yoloEnabled: nextMode === 'plan' ? false : cliYoloEnabled,
        },
        { rememberPrePlan: nextMode === 'plan' },
      )
    },
    [activeRuntimeId, applyCliModePreference, cliChatMode, cliYoloEnabled, handleCliYoloChange, restoreClaudeAgentMode],
  )

  const handleClaudePlanShortcut = useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      if (!RUNTIME_CAPABILITIES[activeRuntimeId].supportsPlanMode) return
      if (event.key !== 'Tab' || !event.shiftKey || event.nativeEvent.isComposing) {
        return
      }
      event.preventDefault()
      if (cliChatMode === 'plan') {
        restoreClaudeAgentMode()
        return
      }
      void applyCliModePreference('claude-code', { mode: 'plan', yoloEnabled: false }, { rememberPrePlan: true })
    },
    [activeRuntimeId, applyCliModePreference, cliChatMode, restoreClaudeAgentMode],
  )

  useEffect(() => {
    void cliConversationController
      .updatePermissionProfile({
        mode: cliChatMode,
        yoloEnabled: cliChatMode === 'plan' ? false : cliYoloEnabled,
      })
      .catch((error) => {
        notice(
          t('chat.cliControls.updateError', '无法更新 CLI 配置：{message}').replace(
            '{message}',
            error instanceof Error ? error.message : String(error),
          ),
        )
      })
  }, [activeRuntimeId, cliChatMode, cliConversationController, cliYoloEnabled, t])

  const cliChatRuntimeActions = useMemo((): ChatRuntimeActions => {
    const base = cliRuntimeScope.chatRuntimeActions
    return {
      ...base,
      approveTool: async (action: ChatRuntimeApprovalAction) => {
        const result = await base.approveTool(action)
        if (result.kind === 'handled' && RUNTIME_CAPABILITIES[activeRuntimeId].supportsPlanMode && cliChatMode === 'plan') {
          const { messages } = cliConversationController.getSnapshot()
          const approvedExitPlan = messages.some(
            (message) =>
              message.role === 'tool' &&
              message.toolCalls?.some(
                (toolCall) => toolCall.request.id === action.toolCallId && toolCall.request.name === CLAUDE_EXIT_PLAN_MODE_TOOL,
              ),
          )
          if (approvedExitPlan) {
            restoreClaudeAgentMode()
          }
        }
        return result
      },
    }
  }, [activeRuntimeId, cliChatMode, cliConversationController, cliRuntimeScope, restoreClaudeAgentMode])

  // Each session remembers the model/effort it runs on, so reopening it later
  // restores that choice (Claude Code resumes need it; the other runtimes
  // restore it natively). This is per-session memory only — the default for
  // new conversations changes solely through `handleCliDefaultModelToggle`.
  const rememberedSessionConfigurationRef = useRef<string | null>(null)
  useEffect(() => {
    const ref = activeCliConversationSnapshot?.sessionRef
    const configuration = activeCliConversationSnapshot?.configuration
    if (!ref || !configuration?.modelId) return
    const key = JSON.stringify([ref.runtimeId, ref.nativeSessionId, configuration.modelId, configuration.reasoningEffort])
    if (rememberedSessionConfigurationRef.current === key) return
    rememberedSessionConfigurationRef.current = key
    void cliRuntimeScope.sessionService.rememberConfiguration(ref, {
      modelId: configuration.modelId,
      reasoningEffort: configuration.reasoningEffort,
    })
  }, [activeRuntimeId, activeCliConversationSnapshot, cliRuntimeScope])

  /**
   * "Set as default" / "Remove default" from the model picker. The default is
   * the model plus, when it is the conversation's current model, the effort
   * chosen alongside it; without one, new conversations follow the CLI's own
   * configuration.
   */
  const handleCliDefaultModelToggle = useCallback(
    (modelId: string) => {
      const runtimeId = activeRuntimeId
      const isDefault = cliPreferenceSettingsRef.current.chatOptions.cliModelIdByRuntime?.[runtimeId] === modelId
      const configuration = cliConversationController.getSnapshot().configuration
      const preference = isDefault
        ? null
        : {
            modelId,
            reasoningEffort: configuration?.modelId === modelId ? configuration.reasoningEffort : null,
          }
      cliPreferenceSettingsRef.current = setCliRuntimeDefault(cliPreferenceSettingsRef.current, runtimeId, preference)
      void updateSettings((current) => setCliRuntimeDefault(current, runtimeId, preference))
    },
    [activeRuntimeId, cliConversationController, updateSettings],
  )

  const handleCliModelChange = useCallback(
    (modelId: string | null) => {
      const defaultPreference = resolveCliRuntimePreference(cliPreferenceSettingsRef.current, activeRuntimeId, [])
      const rememberedEffort = modelId && defaultPreference.modelId === modelId ? defaultPreference.reasoningEffort : undefined
      void cliConversationController
        .updateConfiguration({
          modelId,
          reasoningEffort: rememberedEffort ?? null,
        })
        .catch((error) => {
          notice(
            t('chat.cliControls.updateError', '无法更新 CLI 配置：{message}').replace(
              '{message}',
              error instanceof Error ? error.message : String(error),
            ),
          )
        })
    },
    [activeRuntimeId, cliConversationController, t],
  )

  const handleCliReasoningEffortChange = useCallback(
    (reasoningEffort: string | null) => {
      void cliConversationController.updateConfiguration({ reasoningEffort }).catch((error) => {
        notice(
          t('chat.cliControls.updateError', '无法更新 CLI 配置：{message}').replace(
            '{message}',
            error instanceof Error ? error.message : String(error),
          ),
        )
      })
    },
    [cliConversationController, t],
  )

  const handleCliUserMessageRewrite = useCallback(
    async (sourceMessage: ChatUserMessage, editedMessage: ChatUserMessage, turnConfiguration?: CliTurnConfiguration) => {
      if (!RUNTIME_CAPABILITIES[activeRuntimeId].supportsMessageRewrite) {
        throw new Error('CLI conversation is not ready for editing.')
      }
      try {
        let rewriteResult: Awaited<ReturnType<typeof rewriteCliConversationTurn>> | null = null
        const completed = await cliOperationCoordinator.transition(cliConversationController, async (isCurrent) => {
          const environmentContext = await buildCliEnvironmentContext({
            app,
            runtimeId: activeRuntimeId,
            currentFile: seesCurrentFile(app, activeRuntimeId, activeProfileId) ? activeFile : null,
            currentFileViewState: app.workspace.getActiveViewState(),
            firstTurn: isFirstCliTurn(cliConversationController.getSnapshot().messages, sourceMessage.id),
            project: getConversationProject(),
            systemPrompt: settings.systemPrompt,
          })
          rewriteResult = await rewriteCliConversationTurn({
            settings,
            scope: cliRuntimeScope,
            controller: cliConversationController,
            runtimeId: activeRuntimeId,
            sourceUserMessageId: sourceMessage.id,
            environmentContext,
            tellsTime: knowsTime(app, activeRuntimeId, activeProfileId),
            permissionProfile: cliPermissionProfileRef.current,
            configuration: turnConfiguration,
            userMessage: {
              ...editedMessage,
              id: sourceMessage.id,
            },
          })
          if (!isCurrent() || !rewriteResult) return
          await createOrTouchCliConversation(cliConversationId, rewriteResult.sessionRef)
          if (rewriteResult.overlayError) {
            console.warn('Failed to save rewritten CLI metadata', {
              conversationId: cliConversationId,
              error: rewriteResult.overlayError.message,
            })
          }
        })
        if (!completed) return
      } catch (error) {
        notice(
          t('chat.cliSurface.submitError', 'Could not send the CLI message: {message}').replace(
            '{message}',
            error instanceof Error ? error.message : String(error),
          ),
        )
        throw error
      }
    },
    [
      activeRuntimeId,
      activeProfileId,
      activeFile,
      getConversationProject,
      app,
      cliConversationController,
      cliConversationId,
      cliOperationCoordinator,
      cliPermissionProfileRef,
      cliRuntimeScope,
      createOrTouchCliConversation,
      settings,
      t,
    ],
  )

  return {
    cliPreferenceSettingsRef,
    syncCliConversationTitle,

    cliChatMode,
    cliYoloEnabled,
    shownChatMode: (RUNTIME_CAPABILITIES[activeRuntimeId].supportsAskMode && cliChatMode === 'agent' && cliYoloEnabled
      ? 'agent-yolo'
      : cliChatMode) satisfies ChatModeSelectValue as ChatModeSelectValue,

    cliConversationController,
    setCliConversationController,
    cliConversationId,
    setCliConversationId,
    activeCliConversationSnapshot,
    isCliRunActive,
    cliOperationCoordinator,
    cliOperationSnapshot,
    cliSubmissionPending,
    cliTransitioning,
    cliModelCatalog,
    cliSkillEntries,
    refreshCliSkills,

    transitionCliSession,
    createFreshCliConversation,

    activeProfileId,
    setActiveProfileId,
    switchProfile,

    consumeAcceptedCliDraft,
    consumePresentedCliDraft,

    applyCliModePreference,
    restoreClaudeAgentMode,
    handleCliModeSelectChange,
    handleCliYoloChange,
    handleClaudePlanShortcut,
    cliChatRuntimeActions,

    handleCliModelChange,
    handleCliReasoningEffortChange,
    handleCliDefaultModelToggle,
    handleCliUserMessageRewrite,
  }
}
