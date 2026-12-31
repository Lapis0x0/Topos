import { type Dispatch, type MutableRefObject, type SetStateAction, useCallback, useRef } from 'react'
import { v4 as uuidv4 } from 'uuid'

import { useLanguage } from '../../contexts/language-context.tsx'
import type {
  CliConversationController,
  CliRuntimeId,
  CliRuntimeModel,
  CliRuntimeScope,
  CliSessionRef,
} from '../../core/cli-runtime/index.ts'
import type { ConversationPreferencesStore } from '../../core/conversations/preferences-store.ts'
import type { ConversationEntry } from '../../core/conversations/types.ts'
import { notice } from '../../platform/app.ts'
import type { ChatSettings } from '../../settings/settings.ts'

import type { CliConversationTarget } from './agent-picker/useAgentSwitching.ts'
import {
  beginChatRuntimeNavigation,
  openCliSessionForNavigation,
  prepareCliConversation,
  registerCliConversationProfileId,
  resolveHermesSessionFallbackUpdate,
} from './cliChatIntegration.ts'
import {
  type PrePlanCliModeMemory,
  prunePrePlanCliMode,
  resolveCliModePreference,
  resolveCliRuntimePreference,
} from './cliRuntimePreferences.ts'

export type UseChatNavigationParams = {
  scope: CliRuntimeScope
  settings: ChatSettings
  activeRuntimeId: CliRuntimeId
  activeRuntimeIdRef: MutableRefObject<CliRuntimeId>
  setActiveRuntimeId: Dispatch<SetStateAction<CliRuntimeId>>
  chatMountedRef: MutableRefObject<boolean>
  cliModeRequestGenerationRef: MutableRefObject<number>
  prePlanCliModeByConversationRef: PrePlanCliModeMemory
  preferencesStore: ConversationPreferencesStore
  cliPreferenceSettingsRef: MutableRefObject<ChatSettings>
  cliModelCatalog: ReadonlyMap<CliRuntimeId, readonly CliRuntimeModel[]>
  hermesProfileId: string | undefined
  setHermesProfileId: (profileId: string | undefined) => void
  setCliConversationController: (controller: CliConversationController) => void
  setCliConversationId: (conversationId: string) => void
  transitionCliSession: (action: (isCurrent: () => boolean) => void | Promise<void>) => Promise<boolean>
  createFreshCliConversation: (runtimeId: CliRuntimeId, profileId?: string) => CliConversationController
  getConversation: (conversationId: string) => ConversationEntry | undefined
  createOrTouchCliConversation: (conversationId: string, session: CliSessionRef) => Promise<void>
}

/** 换 CLI、开新对话、打开列表里的对话。后发起的一次总是盖过先发起的。 */
export function useChatNavigation({
  scope,
  settings,
  activeRuntimeId,
  activeRuntimeIdRef,
  setActiveRuntimeId,
  chatMountedRef,
  cliModeRequestGenerationRef,
  prePlanCliModeByConversationRef,
  preferencesStore,
  cliPreferenceSettingsRef,
  cliModelCatalog,
  hermesProfileId,
  setHermesProfileId,
  setCliConversationController,
  setCliConversationId,
  transitionCliSession,
  createFreshCliConversation,
  getConversation,
  createOrTouchCliConversation,
}: UseChatNavigationParams) {
  const { t } = useLanguage()
  const generationRef = useRef(0)
  const beginNavigation = useCallback(() => {
    cliModeRequestGenerationRef.current += 1
    return beginChatRuntimeNavigation(generationRef, () => chatMountedRef.current)
  }, [chatMountedRef, cliModeRequestGenerationRef])

  const showRuntime = useCallback(
    (runtimeId: CliRuntimeId) => {
      activeRuntimeIdRef.current = runtimeId
      setActiveRuntimeId(runtimeId)
    },
    [activeRuntimeIdRef, setActiveRuntimeId],
  )

  const handleRuntimeChange = useCallback(
    (runtimeId: CliRuntimeId, { newConversation = false, profileId }: CliConversationTarget = {}) => {
      if (runtimeId === activeRuntimeId) return
      const isLatest = beginNavigation()
      void transitionCliSession((isCurrent) => {
        if (!isCurrent() || !isLatest()) return
        // The controller the switch lands on becomes the view's current one
        // directly. Picking a throwaway first and replacing it right after
        // would let the effects keyed on the current controller start work on
        // one whose runtime is disposed before that work runs.
        const controller = newConversation
          ? scope.createConversationRuntime(runtimeId, profileId)
          : scope.selectConversationRuntime(runtimeId, profileId)
        if (!controller.getSnapshot().sessionRef) {
          if (profileId) registerCliConversationProfileId(controller, profileId)
          controller.stageConfiguration(
            resolveCliRuntimePreference(cliPreferenceSettingsRef.current, runtimeId, cliModelCatalog.get(runtimeId) ?? []),
          )
        }
        if (runtimeId === 'hermes') setHermesProfileId(profileId)
        setCliConversationController(controller)
        setCliConversationId(uuidv4())
        showRuntime(runtimeId)
      })
    },
    [
      activeRuntimeId,
      beginNavigation,
      cliModelCatalog,
      cliPreferenceSettingsRef,
      scope,
      setCliConversationController,
      setCliConversationId,
      setHermesProfileId,
      showRuntime,
      transitionCliSession,
    ],
  )

  /** 开新对话，留在此刻的 CLI（和 Hermes 的 profile）上；草稿留在输入框里。 */
  const handleNewChat = useCallback(() => {
    const isLatest = beginNavigation()
    void transitionCliSession((isCurrent) => {
      if (!isCurrent() || !isLatest()) return
      createFreshCliConversation(activeRuntimeId, activeRuntimeId === 'hermes' ? hermesProfileId : undefined)
    })
  }, [activeRuntimeId, beginNavigation, createFreshCliConversation, hermesProfileId, transitionCliSession])

  const handleLoadConversation = useCallback(
    async (conversationId: string) => {
      const isLatest = beginNavigation()
      const failed = (message: string) =>
        notice(t('chat.cliSurface.openError', 'Could not open the CLI session: {message}').replace('{message}', message))
      const ref = getConversation(conversationId)?.cliSession
      if (!ref) {
        failed(t('chat.conversationMissing', 'the conversation is gone'))
        return
      }
      await transitionCliSession(async (isTransitionCurrent) => {
        const isCurrent = () => isTransitionCurrent() && isLatest()
        const result = await openCliSessionForNavigation({
          scope,
          ref,
          isCurrent,
        })
        if (!result) return
        try {
          const { runtimeId } = ref
          const modePreference = resolveCliModePreference(settings, runtimeId, preferencesStore.get(conversationId))
          await prepareCliConversation({
            controller: result.controller,
            scope,
            runtimeId,
            settings,
            permissionProfile: modePreference,
          })
          if (!isCurrent()) return
          result.commit()
          showRuntime(runtimeId)
          setCliConversationController(result.controller)
          setCliConversationId(conversationId)
          // The session's own record says which Hermes profile it lives
          // under, unless that profile is gone and a session of the default
          // one took its place (see `resolveHermesSessionFallbackUpdate`).
          const fallback = resolveHermesSessionFallbackUpdate(runtimeId, result.controller.getSnapshot())
          setHermesProfileId(fallback ? fallback.hermesProfileId : runtimeId === 'hermes' ? ref.profileId : undefined)
          prunePrePlanCliMode(prePlanCliModeByConversationRef, conversationId, runtimeId, modePreference.mode)
          if (fallback) {
            void createOrTouchCliConversation(conversationId, fallback.cliSession).catch((error: unknown) => {
              console.error('Failed to persist Hermes fallback session', error)
            })
          }
          if (result.overlayError) {
            console.warn('Failed to restore CLI conversation metadata', result.overlayError)
          }
        } finally {
          result.release()
        }
      })
    },
    [
      beginNavigation,
      createOrTouchCliConversation,
      getConversation,
      preferencesStore,
      prePlanCliModeByConversationRef,
      scope,
      setCliConversationController,
      setCliConversationId,
      setHermesProfileId,
      settings,
      showRuntime,
      t,
      transitionCliSession,
    ],
  )

  return { handleRuntimeChange, handleNewChat, handleLoadConversation }
}
