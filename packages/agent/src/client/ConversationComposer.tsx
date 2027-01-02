import type { Context } from '@topos/cordis'
import { useObservable } from '@topos/core/client'
import { type ComponentProps, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { AssistantSelect } from '../components/chat-view/agent-picker/AssistantSelect.tsx'
import { ChatModeSelect, type ExtraMode, TOPOS_CHAT_MODES } from '../components/chat-view/chat-input/ChatModeSelect.tsx'
import ChatUserInput from '../components/chat-view/chat-input/ChatUserInput.tsx'
import { CliRuntimeControls } from '../components/chat-view/chat-input/CliRuntimeControls.tsx'
import { editorStateToPlainText } from '../components/chat-view/chat-input/utils/editor-state-to-plain-text.ts'
import { newInputMessage, useChatInput } from '../components/chat-view/useChatInput.ts'
import { aboutSelection } from '../components/chat-view/useComposedDrafts.ts'
import { confirmFullAccess } from '../components/modals/full-access.ts'
import { useApp } from '../contexts/app-context.tsx'
import { useLanguage } from '../contexts/language-context.tsx'
import { useSettings } from '../contexts/settings-context.tsx'
import { findAssistant } from '../core/assistants/types.ts'
import type { LiteSkillEntry } from '../core/skills/skills.ts'
import { notice } from '../platform/app.ts'
import type { ComposeDraft } from '../shared/compose.ts'
import { EmbeddedFrame, useOwnApp } from './EmbeddedFrame.tsx'
import type { AgentMode, EmbeddedChat, EmbeddedConversation } from './embedded.ts'

export interface ComposerExtraMode extends ExtraMode {
  /** Shown while nothing is written. */
  placeholder: string
  /** It can be sent with nothing written. */
  allowEmpty?: boolean
}

export interface ConversationComposerProps {
  ctx: Context
  /** From `ctx.agent.embed()`. */
  conversation: EmbeddedConversation
  /** An `AgentMode`, or the id of an extra mode. */
  mode: string
  onModeChange(mode: string): void
  /** What the window around it does itself with what is written, offered beside the modes of the agent. */
  extraModes?: readonly ComposerExtraMode[]
  onSubmitExtra?(mode: string, text: string): void
  /** Can be chosen until the first message; the default assistant without it. */
  assistantId?: string
  onAssistantChange?(id: string): void
  /** `<provider>/<model>`; the assistant's own without it. */
  modelId?: string
  onModelChange?(id: string): void
  /** Asked when a message is sent: what goes along with it. `context` is not shown. */
  context?(): { selection?: ComposeDraft['selection']; context?: string }
  /** The agent has taken a message. */
  onSent?(): void
  onTextChange?(text: string): void
  autoFocus?: boolean
}

const isAgentMode = (mode: string): mode is AgentMode => (TOPOS_CHAT_MODES as readonly string[]).includes(mode)
const nothing = () => {}

/** The input box of the chat window, for an embedded conversation: what is asked, and by which assistant, model and mode it is answered. */
export function ConversationComposer(props: ConversationComposerProps) {
  const app = useOwnApp(props.ctx)
  return (
    <EmbeddedFrame ctx={props.ctx} app={app} className="topos-agent-embedded-composer">
      <Composer {...props} conversation={props.conversation as EmbeddedChat} />
    </EmbeddedFrame>
  )
}

function Composer({
  conversation,
  mode,
  onModeChange,
  extraModes,
  onSubmitExtra,
  assistantId,
  onAssistantChange = nothing,
  modelId,
  onModelChange = nothing,
  context,
  onSent,
  onTextChange,
  autoFocus,
}: Omit<ConversationComposerProps, 'conversation'> & { conversation: EmbeddedChat }) {
  const app = useApp()
  const { t } = useLanguage()
  const { settings, updateSettings } = useSettings()
  const { hasMessages, running } = useObservable(conversation.state)
  const effort = useObservable(conversation.effort)
  const {
    inputMessage,
    inputRef,
    inputReplacementVersion,
    getLatestInputMessage,
    getLatestInputContent,
    replaceInputMessage,
    handleMainInputChange,
    handleMainInputMentionablesChange,
    handleMainInputMentionableDelete,
    handleMainInputSkillsChange,
  } = useChatInput(app, 'topos', { followsSelection: false })
  const extra = extraModes?.find(({ id }) => id === mode)

  useEffect(() => {
    if (isAgentMode(mode)) conversation.setMode(mode)
  }, [conversation, mode])

  const models = useModels(conversation)
  const assistants = useSyncExternalStore(app.assistants.subscribe, app.assistants.getSnapshot)
  const configuration = useMemo(() => {
    if (!models) return null
    const wanted = modelId ?? findAssistant(assistants, assistantId).modelId
    return { models: [...models], modelId: models.find(({ id }) => id === wanted)?.id ?? null, reasoningEffort: effort }
  }, [assistantId, assistants, effort, modelId, models])
  const skills = useSkills(conversation, assistantId, extra === undefined)

  const send: ComponentProps<typeof ChatUserInput>['onSubmit'] = (content) => {
    const text = editorStateToPlainText(content)
    const draft = { ...getLatestInputMessage(), content }
    const isEmpty = !text.trim() && draft.mentionables.length === 0 && !draft.selectedSkills?.length
    if (running || (isEmpty && !extra?.allowEmpty)) return
    if (!isAgentMode(mode)) return onSubmitExtra?.(mode, text)
    const { selection, context: told } = context?.() ?? {}
    const message = selection ? aboutSelection(draft, selection, conversation.nameOf()) : draft
    conversation.submit(message, { mode, assistantId, modelId: configuration?.modelId ?? modelId, context: told }).then(
      (accepted) => {
        if (!accepted) return
        // what was written meanwhile stays
        const { content: now } = getLatestInputMessage()
        if (now && editorStateToPlainText(now) === text) replaceInputMessage(newInputMessage())
        onSent?.()
      },
      (error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error)
        notice(t('chat.cliSurface.submitError', 'Could not send the CLI message: {message}').replace('{message}', reason))
      },
    )
  }

  const chooseMode = (next: string) => {
    if (next !== 'agent-yolo') return onModeChange(next)
    confirmFullAccess({ app, t, settings, updateSettings, runtimeId: 'topos', onConfirm: () => onModeChange(next) })
  }

  return (
    <ChatUserInput
      ref={inputRef}
      initialSerializedEditorState={null}
      getInitialSerializedEditorState={getLatestInputContent}
      replacementVersion={inputReplacementVersion}
      onChange={handleMainInputChange}
      onTextChange={onTextChange}
      onSubmit={send}
      onFocus={nothing}
      mentionables={inputMessage.mentionables}
      setMentionables={handleMainInputMentionablesChange}
      onDeleteFromAll={handleMainInputMentionableDelete}
      selectedSkills={inputMessage.selectedSkills}
      setSelectedSkills={handleMainInputSkillsChange}
      skillEntries={skills}
      enableAttachments={false}
      autoFocus={autoFocus}
      placeholder={extra?.placeholder}
      allowEmpty={extra?.allowEmpty}
      isGenerating={running}
      onAbort={() => conversation.stop()}
      modeControl={
        <>
          <ChatModeSelect
            mode={mode}
            onChange={chooseMode}
            availableModes={TOPOS_CHAT_MODES}
            extraModes={extraModes}
            onExtraModeChange={onModeChange}
            yoloByMode={{}}
            onYoloChange={nothing}
            showYoloToggle={false}
            sideOffset={8}
          />
          {!extra && <AssistantSelect value={assistantId} disabled={hasMessages || running} onChange={onAssistantChange} />}
        </>
      }
      runtimeControls={
        <CliRuntimeControls
          configuration={configuration}
          runtimeId="topos"
          disabled={running}
          onModelChange={(id) => {
            if (!id) return
            conversation.effort.set(null)
            onModelChange(id)
          }}
          onReasoningEffortChange={(next) => conversation.effort.set(next)}
        />
      }
    />
  )
}

/** The models there are; `null` until they are known. */
function useModels({ scope }: EmbeddedChat) {
  const known = useSyncExternalStore(
    (listener) => scope.subscribeToModelCatalog(listener),
    () => scope.getModelCatalogSnapshot().get('topos'),
  )
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    void scope
      .warmModelCatalog('topos')
      .catch(() => {})
      .then(() => setAsked(true))
  }, [scope])
  return known ?? (asked ? NO_MODELS : null)
}
const NO_MODELS: [] = []

function useSkills(conversation: EmbeddedChat, assistantId: string | undefined, wanted: boolean): LiteSkillEntry[] {
  const [skills, setSkills] = useState<LiteSkillEntry[]>([])
  useEffect(() => {
    if (!wanted) return
    let current = true
    conversation.skills(assistantId).then(
      (found) => {
        if (current) setSkills(found.map((skill) => ({ ...skill, mode: 'lazy', isReadOnly: true })))
      },
      (error: unknown) => console.warn('Failed to read the skills', error),
    )
    return () => {
      current = false
    }
  }, [assistantId, conversation, wanted])
  return skills
}
