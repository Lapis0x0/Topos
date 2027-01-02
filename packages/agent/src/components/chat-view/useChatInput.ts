import { type MutableRefObject, useCallback, useEffect, useRef, useState } from 'react'
import { v4 as uuidv4 } from 'uuid'

import type { CliRuntimeId } from '../../core/cli-runtime/index.ts'
import type { App } from '../../platform/app.ts'
import type { ChatUserMessage } from '../../types/chat.ts'
import type { Mentionable, MentionableAssistantQuote, MentionableBlockData, SerializedMentionable } from '../../types/mentionable.ts'
import { deserializeMentionable, getMentionableKey, serializeMentionable } from '../../utils/chat/mentionable.ts'
import {
  addOrUpdateMentionable,
  createAssistantQuoteMentionable,
  createSelectionBlockMentionable,
  getMaxAssistantQuoteNumber,
  isSyncSelectionMentionable,
} from '../../utils/chat/selection-mentionables.ts'

import { ChatInputDraftHolder } from './chat-input/chatInputDraft.ts'
import { editorStateToPlainText } from './chat-input/utils/editor-state-to-plain-text.ts'
import type { ChatUserInputProps, ChatUserInputRef } from './chat-input/ChatUserInput.tsx'

export const newInputMessage = (): ChatUserMessage => ({
  role: 'user',
  content: null,
  promptContent: null,
  id: uuidv4(),
  mentionables: [],
  selectedSkills: [],
})

/** 没发出去的草稿，随视图的状态保存，下次打开时放回输入框。附件的内容太大，不在里面。 */
export interface SavedDraft {
  content: ChatUserMessage['content']
  mentionables: SerializedMentionable[]
}

const ATTACHMENTS: ReadonlySet<Mentionable['type']> = new Set(['image', 'pdf', 'office', 'text-attachment'])

const saveDraft = ({ content, mentionables }: ChatUserMessage): SavedDraft | undefined => {
  const kept = mentionables.filter((mentionable) => !ATTACHMENTS.has(mentionable.type) && !isSyncSelectionMentionable(mentionable))
  const empty = kept.length === 0 && (!content || editorStateToPlainText(content).trim() === '')
  return empty ? undefined : { content, mentionables: kept.map(serializeMentionable) }
}

const restoreDraft = (app: App, { content, mentionables }: SavedDraft): ChatUserMessage => ({
  ...newInputMessage(),
  content,
  mentionables: mentionables.map((mentionable) => deserializeMentionable(mentionable, app)).filter((mentionable) => mentionable !== null),
})

const keyOf = (mentionable: Mentionable): string => getMentionableKey(serializeMentionable(mentionable))

/**
 * 输入栏的草稿：正文、mentionable、批注和选中的技能，以及 ChatUserInput 里
 * 只改草稿的那些事件处理器。发送、停止和斜杠命令见 useChatSubmit。
 */
export function useChatInput(
  app: App,
  activeRuntimeId: CliRuntimeId,
  {
    followsSelection = true,
    savedDraft,
    onDraftChange,
  }: { followsSelection?: boolean; savedDraft?: SavedDraft; onDraftChange?: (draft: SavedDraft | undefined) => void } = {},
) {
  const [inputMessage, setInputMessageState] = useState(() => (savedDraft ? restoreDraft(app, savedDraft) : newInputMessage()))
  const inputDraftHolderRef = useRef<ChatInputDraftHolder | null>(null)
  inputDraftHolderRef.current ??= new ChatInputDraftHolder(inputMessage)
  const inputDraftHolder = inputDraftHolderRef.current
  const inputDraftRevisionRef = useRef(0)
  const [inputReplacementVersion, setInputReplacementVersion] = useState(0)

  const getLatestInputMessage = useCallback(() => inputDraftHolder.get(), [inputDraftHolder])
  const getLatestInputContent = useCallback(() => inputDraftHolder.get().content, [inputDraftHolder])
  const setInputMessage = useCallback(
    (updater: (message: ChatUserMessage) => ChatUserMessage) => {
      const next = inputDraftHolder.update(updater)
      inputDraftRevisionRef.current += 1
      setInputMessageState(next)
    },
    [inputDraftHolder],
  )
  const replaceInputMessage = useCallback(
    (message: ChatUserMessage) => {
      const next = inputDraftHolder.replace(message)
      inputDraftRevisionRef.current += 1
      setInputMessageState(next)
      setInputReplacementVersion(inputDraftHolder.getReplacementVersion())
    },
    [inputDraftHolder],
  )

  useEffect(() => onDraftChange?.(saveDraft(inputDraftHolder.get())), [inputDraftHolder, inputMessage, onDraftChange])

  // 技能是各个 CLI 自己的，换了 CLI 就不再成立
  const previousRuntimeIdRef = useRef(activeRuntimeId)
  useEffect(() => {
    if (previousRuntimeIdRef.current === activeRuntimeId) return
    previousRuntimeIdRef.current = activeRuntimeId
    setInputMessage((message) => ((message.selectedSkills?.length ?? 0) > 0 ? { ...message, selectedSkills: [] } : message))
  }, [activeRuntimeId, setInputMessage])

  const inputRef: MutableRefObject<ChatUserInputRef | null> = useRef(null)
  const focusMainInput = useCallback(() => inputRef.current?.focus(), [])

  const setMentionables = useCallback(
    (update: (mentionables: Mentionable[]) => Mentionable[]) =>
      setInputMessage((message) => {
        const mentionables = update(message.mentionables)
        return mentionables === message.mentionables ? message : { ...message, mentionables, promptContent: null }
      }),
    [setInputMessage],
  )

  // === 对回答的批注 ===

  /**
   * 每条草稿已经用到的最大批注号。只要还有批注，编号就只增不减：删掉一个不会
   * 让其余的重新编号，模型不会看到「批注2」指向和上一轮不同的内容。批注删光
   * 之后重新从 1 开始。
   */
  const quoteSequenceRef = useRef(new Map<string, number>())
  const knownQuoteSequence = useCallback(
    (message: ChatUserMessage) => Math.max(quoteSequenceRef.current.get(message.id) ?? 0, getMaxAssistantQuoteNumber(message.mentionables)),
    [],
  )

  const handleQuoteAssistantSelection = useCallback(
    (quote: {
      id?: string
      annotationNumber?: number
      messageId: string
      conversationId: string
      content: string
      comment?: string
      selector?: MentionableAssistantQuote['selector']
    }) => {
      const message = inputDraftHolder.get()
      const quotes = message.mentionables.filter(
        (mentionable): mentionable is MentionableAssistantQuote => mentionable.type === 'assistant-quote',
      )
      const index = quotes.findIndex((mentionable) => mentionable.id === quote.id)
      const known = knownQuoteSequence(message)
      const annotationNumber =
        quotes[index]?.annotationNumber ?? (index >= 0 ? index + 1 : Math.max(quote.annotationNumber ?? 0, known + 1))
      quoteSequenceRef.current.set(message.id, Math.max(known, annotationNumber))
      setMentionables((mentionables) =>
        addOrUpdateMentionable(mentionables, createAssistantQuoteMentionable({ ...quote, annotationNumber })),
      )
      if (!quote.id) window.requestAnimationFrame(focusMainInput)
    },
    [focusMainInput, inputDraftHolder, knownQuoteSequence, setMentionables],
  )

  const handleDeleteAssistantQuote = useCallback(
    (id: string) => {
      const message = inputDraftHolder.get()
      const rest = message.mentionables.filter((mentionable) => mentionable.type !== 'assistant-quote' || mentionable.id !== id)
      if (getMaxAssistantQuoteNumber(rest) === 0) {
        quoteSequenceRef.current.delete(message.id)
      } else {
        quoteSequenceRef.current.set(message.id, knownQuoteSequence(message))
      }
      setInputMessage((current) => ({ ...current, mentionables: rest }))
    },
    [inputDraftHolder, knownQuoteSequence, setInputMessage],
  )

  // === 笔记里的选区 ===

  /** 跟着选区走的那一个引用：选区变了就换掉，没有选区就拿走。 */
  const syncSelection = useCallback(
    (selection: MentionableBlockData | null) =>
      setMentionables((mentionables) => {
        const current = mentionables.find(isSyncSelectionMentionable)
        if (!selection) {
          return current ? mentionables.filter((mentionable) => mentionable !== current) : mentionables
        }
        const next = createSelectionBlockMentionable(selection)
        if (current && keyOf(current) === keyOf(next)) return mentionables
        const others = mentionables.filter((mentionable) => mentionable !== current)
        // the same passage may be there to stay already
        return others.some((mentionable) => keyOf(mentionable) === keyOf(next)) ? others : [...others, next]
      }),
    [setMentionables],
  )
  useEffect(
    () =>
      followsSelection
        ? app.workspace.onNoteSelection((selection) => syncSelection(selection && { ...selection, source: 'selection-sync' }))
        : undefined,
    [app, followsSelection, syncSelection],
  )

  // === ChatUserInput 的事件 ===

  const handleMainInputChange = useCallback<ChatUserInputProps['onChange']>(
    (content) => {
      inputDraftHolder.updateContent(content)
      inputDraftRevisionRef.current += 1
      onDraftChange?.(saveDraft(inputDraftHolder.get()))
    },
    [inputDraftHolder, onDraftChange],
  )
  const handleMainInputMentionablesChange = useCallback<ChatUserInputProps['setMentionables']>(
    (mentionables) => setInputMessage((message) => ({ ...message, mentionables })),
    [setInputMessage],
  )
  const handleMainInputMentionableDelete = useCallback(
    (mentionable: Mentionable) => {
      const key = keyOf(mentionable)
      setInputMessage((message) => ({
        ...message,
        mentionables: message.mentionables.filter((candidate) => keyOf(candidate) !== key),
      }))
    },
    [setInputMessage],
  )
  /** CLI 一轮只带一个技能，后选的替换先选的。 */
  const handleMainInputSkillsChange = useCallback<NonNullable<ChatUserInputProps['setSelectedSkills']>>(
    (selectedSkills) =>
      setInputMessage((message) => ({
        ...message,
        selectedSkills: selectedSkills.slice(-1),
        promptContent: null,
      })),
    [setInputMessage],
  )

  return {
    inputMessage,
    inputRef,
    inputReplacementVersion,
    inputDraftRevisionRef,
    getLatestInputMessage,
    getLatestInputContent,
    setInputMessage,
    replaceInputMessage,
    focusMainInput,
    handleQuoteAssistantSelection,
    handleDeleteAssistantQuote,
    handleMainInputChange,
    handleMainInputMentionablesChange,
    handleMainInputMentionableDelete,
    handleMainInputSkillsChange,
  }
}
