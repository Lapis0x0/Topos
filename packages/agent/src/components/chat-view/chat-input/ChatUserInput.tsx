import { type SerializedEditorState } from 'lexical'
import { FilePlus2 } from '../../../platform/icons.tsx'
import { notice } from '../../../platform/app.ts'
import {
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'

import { useApp } from '../../../contexts/app-context.tsx'
import { useLanguage } from '../../../contexts/language-context.tsx'
import { useSettings } from '../../../contexts/settings-context.tsx'
import type { ChatModeSelectValue, ToolChatMode } from '../../../core/agent/chat-mode.ts'
import type { LiteSkillEntry } from '../../../core/skills/skills.ts'
import { SNIPPETS_PATH, openSnippetsFile } from '../../../core/snippets/snippets.ts'
import type { SnippetEntry } from '../../../core/snippets/snippets.ts'
import { type ChatSelectedSkill } from '../../../types/chat.ts'
import { type Mentionable } from '../../../types/mentionable.ts'
import { getMentionableKey, serializeMentionable } from '../../../utils/chat/mentionable.ts'
import { useSnippetEntries } from '../hooks/useSnippetEntries.ts'

import { type ChatInputEditorSeed, isChatInputEmpty, resolveChatInputEditorSeed } from './chatInputDraft.ts'
import { CODEX_CHAT_MODES, ChatModeSelect, type YoloByMode } from './ChatModeSelect.tsx'
import { ChatQuickAccess } from './ChatQuickAccess.tsx'
import ChatSkillBadge from './ChatSkillBadge.tsx'
import { FileUploadButton } from './FileUploadButton.tsx'
import MentionableBadge, { selectBadgeMentionables } from './MentionableBadge.tsx'
import MessageInputCore, { type MessageInputCoreRef } from './MessageInputCore.tsx'
import { canAcceptDrop } from './plugins/drop/resolveDrop.ts'
import type { SlashCommand } from './plugins/mention/SkillSlashPlugin.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { plainTextToEditorState } from './utils/plain-text-to-editor-state.ts'
import { editorStateToPlainText } from './utils/editor-state-to-plain-text.ts'
import { setCssProps } from '../../../utils/dom/css-props.ts'

export type ChatUserInputRef = {
  focus: () => void
  insertText: (text: string) => void
  appendText: (text: string) => void
  replaceText: (text: string) => void
  submit: () => void
}

export type ChatUserInputControlLayout = 'composer-toolbar' | 'inline'

/** Stable default so the mode selector's props identity survives re-renders. */
const EMPTY_YOLO_BY_MODE: YoloByMode = {}

export type ChatUserInputProps = {
  initialSerializedEditorState: SerializedEditorState | null
  getInitialSerializedEditorState?: () => SerializedEditorState | null
  replacementVersion?: number
  onChange: (content: SerializedEditorState) => void
  onSubmit: (content: SerializedEditorState) => void
  onFocus: () => void
  mentionables: Mentionable[]
  setMentionables: (mentionables: Mentionable[]) => void
  selectedSkills?: ChatSelectedSkill[]
  setSelectedSkills?: (skills: ChatSelectedSkill[]) => void
  enableSkills?: boolean
  autoFocus?: boolean
  addedBlockKey?: string | null
  // 用于显示聚合后的 mentionables(包含历史消息中的文件)
  displayMentionables?: Mentionable[]
  // 删除时从所有消息中删除的回调
  onDeleteFromAll?: (mentionable: Mentionable) => void
  runtimeControls?: ReactNode
  showPlaceholder?: boolean
  // Compact mode: hide controls for historical messages
  compact?: boolean
  hideBadgeMentionables?: boolean
  onToggleCompact?: () => void
  currentChatMode?: ChatModeSelectValue
  onSelectChatModeForConversation?: (mode: ChatModeSelectValue) => void
  chatMode?: ChatModeSelectValue
  onChatModeChange?: (mode: ChatModeSelectValue) => void
  chatModeOptions?: readonly ChatModeSelectValue[]
  yoloByMode?: YoloByMode
  onYoloChange?: (mode: ToolChatMode, enabled: boolean) => void
  showYoloToggle?: boolean
  controlLayout?: ChatUserInputControlLayout
  onControlPopoverOpenChange?: (isOpen: boolean) => void
  onEditorKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void
  enableResize?: boolean
  onRunSlashCommand?: (command: SlashCommand) => void
  nativeSlashCommands?: SlashCommand[]
  // 当父级正在执行 conversation run 时，发送按钮切换为停止按钮（圆形 + 方块）
  isGenerating?: boolean
  onAbort?: () => void
  showQuickAccess?: boolean
  /** The skills of the CLI. */
  skillEntries?: LiteSkillEntry[]
  quickAccessSnippetEntries?: SnippetEntry[]
  allowImageAttachments?: boolean
  /** Files can be added to the message. Default true. */
  enableAttachments?: boolean
  /** Instead of what the chat window says while the box is empty. */
  placeholder?: string
  /** An empty message may be sent too. */
  allowEmpty?: boolean
  onTextChange?: (text: string) => void
  /** Instead of the choice of a mode. */
  modeControl?: ReactNode
}

const NO_SKILLS: LiteSkillEntry[] = []
const DEFAULT_INPUT_HEIGHT = 80
const MIN_INPUT_HEIGHT = 80
const MAX_INPUT_HEIGHT = 520

const ChatUserInput = forwardRef<ChatUserInputRef, ChatUserInputProps>(
  (
    {
      initialSerializedEditorState,
      getInitialSerializedEditorState,
      replacementVersion = 0,
      onChange,
      onSubmit,
      onFocus,
      mentionables,
      setMentionables,
      selectedSkills = [],
      setSelectedSkills,
      enableSkills = true,
      autoFocus = false,
      displayMentionables,
      onDeleteFromAll,
      runtimeControls,
      showPlaceholder = true,
      compact = false,
      hideBadgeMentionables = false,
      onToggleCompact,
      currentChatMode,
      onSelectChatModeForConversation,
      chatMode,
      onChatModeChange,
      chatModeOptions = CODEX_CHAT_MODES,
      yoloByMode = EMPTY_YOLO_BY_MODE,
      onYoloChange,
      showYoloToggle = true,
      controlLayout = 'composer-toolbar',
      onControlPopoverOpenChange,
      onEditorKeyDown,
      enableResize = false,
      onRunSlashCommand,
      nativeSlashCommands,
      isGenerating = false,
      onAbort,
      showQuickAccess = false,
      skillEntries,
      quickAccessSnippetEntries,
      allowImageAttachments = true,
      enableAttachments = true,
      placeholder,
      allowEmpty = false,
      onTextChange,
      modeControl,
    },
    ref,
  ) => {
    const app = useApp()
    const { t } = useLanguage()
    const { settings, updateSettings } = useSettings()
    const mentionDisplayMode = settings.chatOptions.mentionDisplayMode ?? 'inline'
    const rememberedInputHeight = useMemo(() => {
      const chatInputHeight = settings.chatOptions.chatInputHeight
      if (typeof chatInputHeight !== 'number') {
        return null
      }
      return Math.max(MIN_INPUT_HEIGHT, Math.min(MAX_INPUT_HEIGHT, chatInputHeight))
    }, [settings.chatOptions.chatInputHeight])

    const coreRef = useRef<MessageInputCoreRef>(null)
    const containerRef = useRef<HTMLDivElement>(null)
    const editorSeedRef = useRef<ChatInputEditorSeed | null>(null)
    const editorSeed = resolveChatInputEditorSeed(editorSeedRef.current, replacementVersion, () =>
      getInitialSerializedEditorState ? getInitialSerializedEditorState() : initialSerializedEditorState,
    )
    editorSeedRef.current = editorSeed
    const latestContentRef = useRef<SerializedEditorState | null>(editorSeed.content)
    const [isTextEmpty, setIsTextEmpty] = useState(() =>
      editorSeed.content ? editorStateToPlainText(editorSeed.content).trim().length === 0 : true,
    )
    const [resizedHeight, setResizedHeight] = useState<number | null>(rememberedInputHeight)
    const resizedHeightRef = useRef<number | null>(rememberedInputHeight)
    const dragStartYRef = useRef(0)
    const dragStartHeightRef = useRef(DEFAULT_INPUT_HEIGHT)
    const fileDragDepthRef = useRef(0)
    const [isFileDragActive, setIsFileDragActive] = useState(false)

    const effectiveMentionables = useMemo(() => displayMentionables ?? mentionables, [displayMentionables, mentionables])
    const badgeMentionables = useMemo(
      () => selectBadgeMentionables(effectiveMentionables, mentionDisplayMode),
      [effectiveMentionables, mentionDisplayMode],
    )
    const effectiveSelectedSkills = useMemo(() => (enableSkills ? selectedSkills : []), [enableSkills, selectedSkills])
    const selectedSkillsRef = useRef(effectiveSelectedSkills)
    selectedSkillsRef.current = effectiveSelectedSkills
    const availableSkills = enableSkills ? (skillEntries ?? NO_SKILLS) : NO_SKILLS

    const loadedSnippetEntries = useSnippetEntries()
    const availableSnippets = quickAccessSnippetEntries ?? loadedSnippetEntries

    const handleCreateSnippetsFile = useCallback(() => {
      void (async () => {
        try {
          await openSnippetsFile(app)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          notice(`${SNIPPETS_PATH}: ${message}`)
        }
      })()
    }, [app])

    useEffect(() => {
      latestContentRef.current = editorSeed.content
      const nextIsEmpty = editorSeed.content ? editorStateToPlainText(editorSeed.content).trim().length === 0 : true
      setIsTextEmpty((current) => (current === nextIsEmpty ? current : nextIsEmpty))
    }, [editorSeed])

    useEffect(() => {
      if (!compact) {
        return
      }

      const activeElement = (containerRef.current?.ownerDocument ?? document).activeElement
      if (activeElement instanceof HTMLElement && containerRef.current?.contains(activeElement)) {
        activeElement.blur()
      }
    }, [compact])

    useEffect(() => {
      setResizedHeight(rememberedInputHeight)
    }, [rememberedInputHeight])

    useEffect(() => {
      resizedHeightRef.current = resizedHeight
    }, [resizedHeight])

    useEffect(() => {
      const { body } = containerRef.current?.ownerDocument ?? document
      return () => {
        setCssProps(body, {
          '--topos-agent-chat-input-resize-cursor': '',
          '--topos-agent-chat-input-resize-user-select': '',
        })
      }
    }, [])

    const handleChange = useCallback(
      (content: SerializedEditorState) => {
        latestContentRef.current = content
        onChange(content)
      },
      [onChange],
    )

    const handleTextContentChange = useCallback(
      (text: string) => {
        const nextIsEmpty = text.trim().length === 0
        setIsTextEmpty((current) => (current === nextIsEmpty ? current : nextIsEmpty))
        onTextChange?.(text)
      },
      [onTextChange],
    )

    const isBlank = showPlaceholder && !compact && isTextEmpty && effectiveMentionables.length === 0 && effectiveSelectedSkills.length === 0
    const submitDisabled = !allowEmpty && isChatInputEmpty(isTextEmpty ? '' : 'content', mentionables.length, selectedSkills.length)

    const handleEnter = useCallback(() => {
      const content = latestContentRef.current ?? (allowEmpty ? plainTextToEditorState('') : null)
      if (content) {
        onSubmit(content)
      }
    }, [allowEmpty, onSubmit])

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          coreRef.current?.focus()
        },
        insertText: (text: string) => {
          coreRef.current?.insertText(text)
        },
        appendText: (text: string) => {
          coreRef.current?.appendText(text)
        },
        replaceText: (text: string) => {
          coreRef.current?.replaceText(text)
        },
        submit: () => {
          coreRef.current?.submit()
        },
      }),
      [],
    )

    const handleDeleteMentionableFromBadge = useCallback(
      (mentionable: Mentionable) => {
        if (onDeleteFromAll) {
          onDeleteFromAll(mentionable)
          return
        }
        const mentionableKey = getMentionableKey(serializeMentionable(mentionable))
        setMentionables(mentionables.filter((item) => getMentionableKey(serializeMentionable(item)) !== mentionableKey))
      },
      [mentionables, onDeleteFromAll, setMentionables],
    )

    const handleDeleteSelectedSkill = useCallback(
      (skillName: string) => {
        if (!setSelectedSkills) {
          return
        }
        setSelectedSkills(effectiveSelectedSkills.filter((skill) => skill.name !== skillName))
      },
      [effectiveSelectedSkills, setSelectedSkills],
    )

    const handleTriggerClick = useCallback((char: string) => {
      coreRef.current?.insertText(char)
    }, [])

    const clearResizeBodyStyles = useCallback(() => {
      setCssProps((containerRef.current?.ownerDocument ?? document).body, {
        '--topos-agent-chat-input-resize-cursor': '',
        '--topos-agent-chat-input-resize-user-select': '',
      })
    }, [])

    const persistResizedHeight = useCallback(
      async (height: number | null) => {
        const nextStoredHeight = height === null ? undefined : Math.max(MIN_INPUT_HEIGHT, Math.min(MAX_INPUT_HEIGHT, Math.round(height)))

        if (settings.chatOptions.chatInputHeight === nextStoredHeight) {
          return
        }

        await updateSettings((current) => ({
          ...current,
          chatOptions: {
            ...current.chatOptions,
            chatInputHeight: nextStoredHeight,
          },
        }))
      },
      [updateSettings, settings.chatOptions.chatInputHeight],
    )

    const startResize = useCallback(
      (clientY: number) => {
        dragStartYRef.current = clientY
        dragStartHeightRef.current =
          resizedHeight ??
          containerRef.current?.querySelector<HTMLElement>('.topos-agent-content-editable')?.offsetHeight ??
          DEFAULT_INPUT_HEIGHT

        const ownerDoc = containerRef.current?.ownerDocument ?? document
        const ownerWin = ownerDoc.defaultView ?? window
        setCssProps(ownerDoc.body, {
          '--topos-agent-chat-input-resize-cursor': 'ns-resize',
          '--topos-agent-chat-input-resize-user-select': 'none',
        })

        const handleMouseMove = (moveEvent: MouseEvent) => {
          const deltaY = dragStartYRef.current - moveEvent.clientY
          const nextHeight = Math.max(MIN_INPUT_HEIGHT, Math.min(MAX_INPUT_HEIGHT, dragStartHeightRef.current + deltaY))
          setResizedHeight(nextHeight)
        }

        const handleMouseUp = () => {
          ownerWin.removeEventListener('mousemove', handleMouseMove)
          ownerWin.removeEventListener('mouseup', handleMouseUp)
          clearResizeBodyStyles()
          void persistResizedHeight(resizedHeightRef.current)
        }

        ownerWin.addEventListener('mousemove', handleMouseMove)
        ownerWin.addEventListener('mouseup', handleMouseUp)
      },
      [clearResizeBodyStyles, persistResizedHeight, resizedHeight],
    )

    const handleResizeHitboxMouseDown = useCallback(
      (event: ReactMouseEvent<HTMLDivElement>) => {
        if (!enableResize || compact) {
          return
        }

        event.preventDefault()
        event.stopPropagation()
        startResize(event.clientY)
      },
      [compact, enableResize, startResize],
    )

    const handleResizeHitboxDoubleClick = useCallback(
      (event: ReactMouseEvent<HTMLDivElement>) => {
        if (!enableResize || compact) {
          return
        }

        event.preventDefault()
        event.stopPropagation()
        setResizedHeight(null)
        void persistResizedHeight(null)
      },
      [compact, enableResize, persistResizedHeight],
    )

    const clearFileDragState = useCallback(() => {
      fileDragDepthRef.current = 0
      setIsFileDragActive(false)
    }, [])

    const handleContainerDragEnter = useCallback(
      (event: ReactDragEvent<HTMLDivElement>) => {
        if (compact || !canAcceptDrop(app, event.dataTransfer)) {
          return
        }

        fileDragDepthRef.current += 1
        setIsFileDragActive(true)
      },
      [app, compact],
    )

    const handleContainerDragOver = useCallback(
      (event: ReactDragEvent<HTMLDivElement>) => {
        if (compact || !canAcceptDrop(app, event.dataTransfer)) {
          return
        }

        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      },
      [app, compact],
    )

    const handleContainerDragLeave = useCallback(
      (event: ReactDragEvent<HTMLDivElement>) => {
        if (compact || !canAcceptDrop(app, event.dataTransfer)) {
          return
        }

        fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1)
        if (fileDragDepthRef.current === 0) {
          setIsFileDragActive(false)
        }
      },
      [app, compact],
    )

    const handleContainerDropCapture = useCallback(() => {
      clearFileDragState()
    }, [clearFileDragState])

    const handleContainerMouseDown = useCallback(
      (event: ReactMouseEvent<HTMLDivElement>) => {
        if (compact) {
          return
        }

        const target = event.target as HTMLElement | null
        if (!target) {
          return
        }

        if (
          target.closest('.topos-agent-chat-user-input-send-row') ||
          target.closest('.topos-agent-chat-user-input-controls') ||
          target.closest('button') ||
          target.closest('[role="button"]')
        ) {
          return
        }

        if (target.closest('.topos-agent-mention')) {
          return
        }

        requestAnimationFrame(() => {
          coreRef.current?.focus()
        })
      },
      [compact],
    )

    const containerStyle = useMemo<CSSProperties | undefined>(() => {
      if (!enableResize || compact || resizedHeight === null) {
        return undefined
      }

      return {
        ['--topos-agent-chat-user-input-height' as string]: `${resizedHeight}px`,
      }
    }, [compact, enableResize, resizedHeight])

    const renderChatModeControl = () =>
      onChatModeChange && chatMode ? (
        <ChatModeSelect
          mode={chatMode}
          onChange={onChatModeChange}
          availableModes={chatModeOptions}
          yoloByMode={yoloByMode}
          onYoloChange={onYoloChange ?? (() => {})}
          showYoloToggle={showYoloToggle}
          side="top"
          sideOffset={8}
        />
      ) : null

    const renderSubmitControl = () => (
      <SubmitButton onClick={() => coreRef.current?.submit()} isGenerating={isGenerating} onAbort={onAbort} disabled={submitDisabled} />
    )

    const handleQuickAccessSkillSelect = (skill: { name: string; description: string; path: string }) => {
      if (!setSelectedSkills) return
      const currentSkills = selectedSkillsRef.current
      if (currentSkills.some((selected) => selected.name === skill.name)) {
        coreRef.current?.focus()
        return
      }
      const nextSkills = [...currentSkills, skill]
      selectedSkillsRef.current = nextSkills
      setSelectedSkills(nextSkills)
      coreRef.current?.insertSkill(skill)
    }

    const handleQuickAccessSnippetSelect = (snippet: { content: string }) => {
      coreRef.current?.insertText(snippet.content)
      requestAnimationFrame(() => coreRef.current?.focus())
    }

    return (
      <div
        className={`topos-agent-chat-user-input-wrapper${compact ? ' topos-agent-chat-user-input-wrapper--compact' : ''}`}
        role="presentation"
      >
        {enableResize && !compact && (
          <div
            className="topos-agent-chat-user-input-resize-hitbox"
            onMouseDown={handleResizeHitboxMouseDown}
            onDoubleClick={handleResizeHitboxDoubleClick}
            role="presentation"
          />
        )}
        {mentionDisplayMode === 'badge' && effectiveSelectedSkills.length > 0 && (
          <div className="topos-agent-chat-user-input-files">
            {effectiveSelectedSkills.map((skill) => (
              <ChatSkillBadge key={skill.name} skill={skill} onDelete={() => handleDeleteSelectedSkill(skill.name)} />
            ))}
          </div>
        )}
        {!hideBadgeMentionables && badgeMentionables.length > 0 && (
          <div className="topos-agent-chat-user-input-files">
            {badgeMentionables.map((mentionable) => {
              const mentionableKey = getMentionableKey(serializeMentionable(mentionable))
              return (
                <MentionableBadge
                  key={mentionableKey}
                  mentionable={mentionable}
                  onDelete={() => handleDeleteMentionableFromBadge(mentionable)}
                  onClick={() => {}}
                />
              )
            })}
          </div>
        )}
        <div
          className="topos-agent-chat-user-input-container"
          ref={containerRef}
          data-resizable={enableResize && !compact ? 'true' : 'false'}
          data-file-drag-active={isFileDragActive ? 'true' : 'false'}
          onClick={compact ? onToggleCompact : undefined}
          onKeyDown={
            compact
              ? (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onToggleCompact?.()
                  }
                }
              : undefined
          }
          onMouseDown={handleContainerMouseDown}
          onDragEnter={handleContainerDragEnter}
          onDragOver={handleContainerDragOver}
          onDragLeave={handleContainerDragLeave}
          onDropCapture={handleContainerDropCapture}
          role={compact ? 'button' : 'presentation'}
          tabIndex={compact ? 0 : undefined}
          style={containerStyle}
        >
          {isFileDragActive && (
            <div className="topos-agent-chat-user-input-drop-hint" aria-hidden="true">
              <FilePlus2 size={24} />
              <span>{t('chat.dropFilesHint', '松开以添加到对话')}</span>
            </div>
          )}
          <div className="topos-agent-chat-user-input-editor" role="presentation">
            {isTextEmpty && effectiveMentionables.length === 0 && effectiveSelectedSkills.length === 0 && compact && (
              <div className="topos-agent-chat-user-input-placeholder">{t('chat.placeholderCompact', '点击展开编辑...')}</div>
            )}
            {placeholder !== undefined && isBlank && <div className="topos-agent-chat-user-input-placeholder">{placeholder}</div>}
            {placeholder === undefined && isBlank && (
              <div className="topos-agent-chat-user-input-placeholder">
                {t('chat.placeholderPrefix', '输入消息...')}{' '}
                <span
                  className="topos-agent-placeholder-trigger"
                  role="button"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    handleTriggerClick('@')
                  }}
                >
                  @
                </span>
                {t('chat.placeholderMentionReferences', '添加引用')}
                {'，'}
                <span
                  className="topos-agent-placeholder-trigger"
                  role="button"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    handleTriggerClick('/')
                  }}
                >
                  /
                </span>
                {t('chat.placeholderSkill', '选择技能或命令')}
              </div>
            )}
            <MessageInputCore
              ref={coreRef}
              initialSerializedEditorState={editorSeed.content}
              replacementVersion={editorSeed.replacementVersion}
              onChange={handleChange}
              onTextContentChange={handleTextContentChange}
              onEnter={handleEnter}
              onKeyDown={onEditorKeyDown}
              onFocus={onFocus}
              autoFocus={autoFocus}
              mentionables={mentionables}
              setMentionables={setMentionables}
              mentionDisplayMode={mentionDisplayMode}
              onDeleteFromAll={onDeleteFromAll}
              displayMentionablesForDelete={effectiveMentionables}
              enableSkills={enableSkills}
              enableAttachments={enableAttachments}
              allowImageAttachments={allowImageAttachments}
              selectedSkills={effectiveSelectedSkills}
              setSelectedSkills={enableSkills ? setSelectedSkills : undefined}
              mentionMenuMode={onSelectChatModeForConversation ? 'entry' : 'direct-search'}
              currentChatMode={currentChatMode}
              chatModeOptions={chatModeOptions}
              onSelectChatMode={onSelectChatModeForConversation ? (mode) => onSelectChatModeForConversation(mode) : undefined}
              skills={availableSkills}
              snippets={availableSnippets}
              onCreateSnippetsFile={handleCreateSnippetsFile}
              onRunSlashCommand={onRunSlashCommand}
              nativeSlashCommands={nativeSlashCommands}
            />
          </div>

          {!compact && controlLayout === 'inline' && (
            <div className="topos-agent-chat-user-input-controls">
              <div className="topos-agent-chat-user-input-controls-left">
                {enableAttachments && (
                  <FileUploadButton allowImages={allowImageAttachments} onUpload={(files) => coreRef.current?.uploadFiles(files)} />
                )}
                {runtimeControls}
              </div>
              <div className="topos-agent-chat-user-input-controls-right">{renderSubmitControl()}</div>
            </div>
          )}

          {!compact && controlLayout === 'composer-toolbar' && (
            <div className="topos-agent-chat-user-input-send-row">
              {enableAttachments && (
                <FileUploadButton allowImages={allowImageAttachments} onUpload={(files) => coreRef.current?.uploadFiles(files)} />
              )}
              <div className="topos-agent-chat-user-input-send-row-right">{renderSubmitControl()}</div>
            </div>
          )}
        </div>
        {!compact && controlLayout === 'composer-toolbar' && (
          <div className="topos-agent-chat-user-input-toolbar">
            <div className="topos-agent-chat-user-input-toolbar-left">{modeControl ?? renderChatModeControl()}</div>
            <div className="topos-agent-chat-user-input-toolbar-right">{runtimeControls}</div>
          </div>
        )}
        {showQuickAccess && !compact ? (
          <div className="topos-agent-chat-quick-access-motion">
            <ChatQuickAccess
              skills={availableSkills}
              snippets={availableSnippets}
              onSelectSkill={handleQuickAccessSkillSelect}
              onSelectSnippet={handleQuickAccessSnippetSelect}
              onPopoverOpenChange={onControlPopoverOpenChange}
            />
          </div>
        ) : null}
      </div>
    )
  },
)

ChatUserInput.displayName = 'ChatUserInput'

export default memo(ChatUserInput)
