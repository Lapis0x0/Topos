import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  $nodesOfType,
  type LexicalEditor,
  type LexicalNode,
  type ParagraphNode,
  type SerializedEditorState,
} from 'lexical'
import { notice } from '../../../platform/app.ts'
import {
  type MouseEvent as ReactMouseEvent,
  type RefObject,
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
import type { ChatModeSelectValue } from '../../../core/agent/chat-mode.ts'
import { type LiteSkillEntry } from '../../../core/skills/skills.ts'
import { type SnippetEntry } from '../../../core/snippets/snippets.ts'
import { type ChatSelectedSkill } from '../../../types/chat.ts'
import {
  type Mentionable,
  type MentionableImage,
  type MentionableOffice,
  type MentionablePDF,
  type MentionableTextAttachment,
  type SerializedMentionable,
} from '../../../types/mentionable.ts'
import { deserializeMentionable, getMentionableKey, getMentionableName, serializeMentionable } from '../../../utils/chat/mentionable.ts'
import { fileToMentionableImage } from '../../../utils/llm/image.ts'
import { fileToMentionableOffice } from '../../../utils/llm/office.ts'
import { fileToMentionablePDF } from '../../../utils/llm/pdf.ts'
import { fileToMentionableTextAttachment } from '../../../utils/llm/text-attachment.ts'

import LexicalContentEditable from './LexicalContentEditable.tsx'
import { setLexicalStateFromExternalState, updateLexicalFromExternalState } from './lexicalExternalState.ts'
import { $createMentionNode, $isMentionNode, MentionNode } from './plugins/mention/MentionNode.ts'
import { $createSkillNode, $isSkillNode, SkillNode } from './plugins/mention/SkillNode.ts'
import type { SlashCommand } from './plugins/mention/SkillSlashPlugin.tsx'
import { type NodeMutations } from './plugins/on-mutation/OnMutationPlugin.tsx'
import { classifyUploadFiles } from './utils/file-upload.ts'

export type MessageInputCoreRef = {
  focus: () => void
  focusEnd: () => void
  insertText: (text: string) => void
  insertSkill: (skill: ChatSelectedSkill) => void
  appendText: (text: string) => void
  replaceText: (text: string) => void
  submit: () => void
  uploadFiles: (files: File[]) => void
}

export type MessageInputCoreProps = {
  initialSerializedEditorState: SerializedEditorState | null
  replacementVersion?: number
  onChange: (content: SerializedEditorState) => void
  onTextContentChange?: (text: string) => void
  onEnter: () => void
  onFocus?: () => void
  autoFocus?: boolean
  disabled?: boolean
  className?: string
  contentClassName?: string
  onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void
  onEditorBackgroundMouseDown?: (event: React.MouseEvent<HTMLDivElement>) => void

  mentionables: Mentionable[]
  setMentionables: (mentionables: Mentionable[]) => void
  mentionDisplayMode?: 'inline' | 'badge'
  onDeleteFromAll?: (mentionable: Mentionable) => void
  displayMentionablesForDelete?: Mentionable[]

  enableSkills?: boolean
  selectedSkills?: ChatSelectedSkill[]
  setSelectedSkills?: (skills: ChatSelectedSkill[]) => void

  enableAttachments?: boolean
  allowImageAttachments?: boolean

  mentionMenuMode?: 'direct-search' | 'entry'
  currentChatMode?: ChatModeSelectValue
  chatModeOptions?: readonly ChatModeSelectValue[]
  onSelectChatMode?: (mode: ChatModeSelectValue) => void
  skills?: LiteSkillEntry[]
  snippets?: SnippetEntry[]
  onCreateSnippetsFile?: () => void
  onRunSlashCommand?: (command: SlashCommand) => void
  nativeSlashCommands?: SlashCommand[]
  onMentionMenuToggle?: (isOpen: boolean) => void
  mentionMenuPlacement?: 'top' | 'bottom'
  mentionMenuContainerRef?: RefObject<HTMLElement | null>
}

const INLINE_MENTIONABLE_TYPES = ['file', 'folder', 'block', 'assistant-quote', 'web-selection', 'image']

const MessageInputCore = forwardRef<MessageInputCoreRef, MessageInputCoreProps>(
  (
    {
      initialSerializedEditorState,
      replacementVersion = 0,
      onChange,
      onTextContentChange,
      onEnter,
      onFocus,
      autoFocus = false,
      disabled = false,
      className,
      contentClassName,
      onKeyDown,
      onEditorBackgroundMouseDown,

      mentionables,
      setMentionables,
      mentionDisplayMode = 'inline',
      onDeleteFromAll,
      displayMentionablesForDelete,

      enableSkills = true,
      selectedSkills = [],
      setSelectedSkills,

      enableAttachments = true,
      allowImageAttachments = true,

      mentionMenuMode,
      currentChatMode,
      chatModeOptions,
      onSelectChatMode,
      skills,
      snippets,
      onCreateSnippetsFile,
      onRunSlashCommand,
      nativeSlashCommands,
      onMentionMenuToggle,
      mentionMenuPlacement,
      mentionMenuContainerRef,
    },
    ref,
  ) => {
    const app = useApp()
    const { t } = useLanguage()
    const { settings } = useSettings()
    const mentionableUnitLabels = useMemo(
      () => ({
        characters: t('common.characters', 'chars'),
        words: t('common.words', 'words'),
        wordsCharacters: t('common.wordsCharacters', 'words/chars'),
        rows: t('common.rows', 'rows'),
        columns: t('common.columns', 'columns'),
      }),
      [t],
    )
    const getInlineMentionName = useCallback(
      (mentionable: Mentionable, assistantQuoteNumber?: number) => {
        if (
          (mentionable.type === 'assistant-quote' || (mentionable.type === 'block' && mentionable.annotationNumber !== undefined)) &&
          assistantQuoteNumber !== undefined
        ) {
          return t('chat.assistantQuote.inputLabel', '批注{index}').replace('{index}', String(assistantQuoteNumber))
        }
        return getMentionableName(mentionable, {
          unitLabels: mentionableUnitLabels,
        })
      },
      [mentionableUnitLabels, t],
    )

    const editorRef = useRef<LexicalEditor | null>(null)
    const contentEditableRef = useRef<HTMLDivElement>(null)
    const [isEditorReady, setIsEditorReady] = useState(false)
    const suppressedDestroyedMentionableKeysRef = useRef<Set<string>>(new Set())
    const suppressedDestroyedSkillNamesRef = useRef<Set<string>>(new Set())
    const appliedReplacementVersionRef = useRef(replacementVersion)

    const effectiveMentionables = useMemo(() => displayMentionablesForDelete ?? mentionables, [displayMentionablesForDelete, mentionables])
    const inlineMentionables = useMemo(() => {
      if (mentionDisplayMode !== 'inline') {
        return [] as Mentionable[]
      }

      return [...mentionables]
    }, [mentionDisplayMode, mentionables])
    const effectiveSelectedSkills = useMemo(() => selectedSkills, [selectedSkills])
    const selectedSkillNames = useMemo(() => effectiveSelectedSkills.map((skill) => skill.name), [effectiveSelectedSkills])

    useEffect(() => {
      if (isEditorReady) return
      let animationFrame = 0
      const checkEditorReady = () => {
        if (editorRef.current) {
          setIsEditorReady(true)
          return
        }
        animationFrame = requestAnimationFrame(checkEditorReady)
      }
      checkEditorReady()
      return () => {
        if (animationFrame) {
          cancelAnimationFrame(animationFrame)
        }
      }
    }, [isEditorReady])

    const handleSubmit = useCallback(() => {
      onEnter()
    }, [onEnter])

    // 一次选了几种文件时，各种文件先后读完，中间没有渲染：接着上一次加完的往后加
    const latestMentionablesRef = useRef(mentionables)
    useEffect(() => {
      latestMentionablesRef.current = mentionables
    }, [mentionables])
    const replaceMentionables = useCallback(
      (next: Mentionable[]) => {
        latestMentionablesRef.current = next
        setMentionables(next)
      },
      [setMentionables],
    )
    const addMentionables = useCallback(
      (added: Mentionable[]) => replaceMentionables([...latestMentionablesRef.current, ...added]),
      [replaceMentionables],
    )

    const handleCreateImageMentionables = useCallback(
      (mentionableImages: MentionableImage[]) => {
        if (mentionableImages.length > 0 && !allowImageAttachments) {
          notice(t('chat.imageUnsupportedByRuntime', 'This CLI runtime does not accept image input.'))
          return
        }
        const newMentionableImages = mentionableImages.filter(
          (m) =>
            !mentionables.some(
              (mentionable) => getMentionableKey(serializeMentionable(mentionable)) === getMentionableKey(serializeMentionable(m)),
            ),
        )
        if (newMentionableImages.length === 0) return
        const editor = editorRef.current
        if (editor) {
          editor.update(() => {
            const nodesToInsert: LexicalNode[] = []
            newMentionableImages.forEach((mentionable) => {
              nodesToInsert.push(
                $createMentionNode(
                  getMentionableName(mentionable, {
                    unitLabels: mentionableUnitLabels,
                  }),
                  serializeMentionable(mentionable),
                ),
              )
              nodesToInsert.push($createTextNode(' '))
            })
            const selection = $getSelection()
            if (selection && $isRangeSelection(selection)) {
              selection.insertNodes(nodesToInsert)
              return
            }

            const root = $getRoot()
            let paragraphNode = root.getFirstChild()
            if (!paragraphNode || !$isParagraphNode(paragraphNode)) {
              const created = $createParagraphNode()
              root.append(created)
              paragraphNode = created
            }
            const paragraph = paragraphNode as ParagraphNode
            nodesToInsert.forEach((node) => {
              paragraph.append(node)
            })
          })
        }
        addMentionables(newMentionableImages)
      },
      [allowImageAttachments, mentionableUnitLabels, mentionables, addMentionables, t],
    )

    const handleCreatePdfMentionables = useCallback(
      (mentionablePdfs: MentionablePDF[]) => {
        const newMentionablePdfs = mentionablePdfs.filter(
          (m) =>
            !mentionables.some(
              (mentionable) => getMentionableKey(serializeMentionable(mentionable)) === getMentionableKey(serializeMentionable(m)),
            ),
        )
        if (newMentionablePdfs.length === 0) return
        const editor = editorRef.current
        if (editor) {
          editor.update(() => {
            const nodesToInsert: LexicalNode[] = []
            newMentionablePdfs.forEach((mentionable) => {
              nodesToInsert.push(
                $createMentionNode(
                  getMentionableName(mentionable, {
                    unitLabels: mentionableUnitLabels,
                  }),
                  serializeMentionable(mentionable),
                ),
              )
              nodesToInsert.push($createTextNode(' '))
            })
            const selection = $getSelection()
            if (selection && $isRangeSelection(selection)) {
              selection.insertNodes(nodesToInsert)
              return
            }

            const root = $getRoot()
            let paragraphNode = root.getFirstChild()
            if (!paragraphNode || !$isParagraphNode(paragraphNode)) {
              const created = $createParagraphNode()
              root.append(created)
              paragraphNode = created
            }
            const paragraph = paragraphNode as ParagraphNode
            nodesToInsert.forEach((node) => {
              paragraph.append(node)
            })
          })
        }
        addMentionables(newMentionablePdfs)
      },
      [mentionableUnitLabels, mentionables, addMentionables],
    )

    const handleCreateOfficeMentionables = useCallback(
      (mentionableOffices: MentionableOffice[]) => {
        const newMentionableOffices = mentionableOffices.filter(
          (m) =>
            !mentionables.some(
              (mentionable) => getMentionableKey(serializeMentionable(mentionable)) === getMentionableKey(serializeMentionable(m)),
            ),
        )
        if (newMentionableOffices.length === 0) return
        const editor = editorRef.current
        if (editor) {
          editor.update(() => {
            const nodesToInsert: LexicalNode[] = []
            newMentionableOffices.forEach((mentionable) => {
              nodesToInsert.push(
                $createMentionNode(
                  getMentionableName(mentionable, {
                    unitLabels: mentionableUnitLabels,
                  }),
                  serializeMentionable(mentionable),
                ),
              )
              nodesToInsert.push($createTextNode(' '))
            })
            const selection = $getSelection()
            if (selection && $isRangeSelection(selection)) {
              selection.insertNodes(nodesToInsert)
              return
            }

            const root = $getRoot()
            let paragraphNode = root.getFirstChild()
            if (!paragraphNode || !$isParagraphNode(paragraphNode)) {
              const created = $createParagraphNode()
              root.append(created)
              paragraphNode = created
            }
            const paragraph = paragraphNode as ParagraphNode
            nodesToInsert.forEach((node) => {
              paragraph.append(node)
            })
          })
        }
        addMentionables(newMentionableOffices)
      },
      [mentionableUnitLabels, mentionables, addMentionables],
    )

    const handleCreateTextAttachmentMentionables = useCallback(
      (mentionableTextAttachments: MentionableTextAttachment[]) => {
        const newMentionables = mentionableTextAttachments.filter(
          (m) =>
            !mentionables.some(
              (mentionable) => getMentionableKey(serializeMentionable(mentionable)) === getMentionableKey(serializeMentionable(m)),
            ),
        )
        if (newMentionables.length === 0) return
        const editor = editorRef.current
        if (editor) {
          editor.update(() => {
            const nodesToInsert: LexicalNode[] = []
            newMentionables.forEach((mentionable) => {
              nodesToInsert.push(
                $createMentionNode(
                  getMentionableName(mentionable, {
                    unitLabels: mentionableUnitLabels,
                  }),
                  serializeMentionable(mentionable),
                ),
              )
              nodesToInsert.push($createTextNode(' '))
            })
            const selection = $getSelection()
            if (selection && $isRangeSelection(selection)) {
              selection.insertNodes(nodesToInsert)
              return
            }

            const root = $getRoot()
            let paragraphNode = root.getFirstChild()
            if (!paragraphNode || !$isParagraphNode(paragraphNode)) {
              const created = $createParagraphNode()
              root.append(created)
              paragraphNode = created
            }
            const paragraph = paragraphNode as ParagraphNode
            nodesToInsert.forEach((node) => {
              paragraph.append(node)
            })
          })
        }
        addMentionables(newMentionables)
      },
      [mentionableUnitLabels, mentionables, addMentionables],
    )

    const handleUploadFiles = useCallback(
      (files: File[]) => {
        if (!enableAttachments) return

        const { imageFiles, pdfFiles, officeFiles, textAttachmentFiles, unsupportedFiles } = classifyUploadFiles(files)
        if (unsupportedFiles.length > 0) {
          notice(
            t('chat.unsupportedFileType', 'Unsupported file type: {names}').replace(
              '{names}',
              unsupportedFiles.map((file) => file.name).join(', '),
            ),
          )
        }
        if (imageFiles.length > 0) {
          void Promise.all(imageFiles.map((file) => fileToMentionableImage(file)))
            .then((mentionableImages) => {
              handleCreateImageMentionables(mentionableImages)
            })
            .catch((error) => {
              console.error('Failed to process uploaded images', error)
              notice(t('chat.processImagesFailed', 'Failed to process uploaded images'))
            })
        }
        if (pdfFiles.length > 0) {
          void Promise.allSettled(pdfFiles.map((file) => fileToMentionablePDF(file))).then((results) => {
            const successes: MentionablePDF[] = []
            results.forEach((result, idx) => {
              if (result.status === 'fulfilled') {
                successes.push(result.value)
              } else {
                const name = pdfFiles[idx]?.name ?? 'PDF'
                console.error(`Failed to extract PDF ${name}`, result.reason)
                notice(
                  t('chat.readPdfFailed', 'Failed to read PDF "{name}": {error}')
                    .replace('{name}', name)
                    .replace('{error}', result.reason instanceof Error ? result.reason.message : 'unknown error'),
                )
              }
            })
            if (successes.length > 0) {
              handleCreatePdfMentionables(successes)
            }
          })
        }
        if (officeFiles.length > 0) {
          void Promise.allSettled(officeFiles.map((file) => fileToMentionableOffice(file))).then((results) => {
            const successes: MentionableOffice[] = []
            results.forEach((result, idx) => {
              if (result.status === 'fulfilled') {
                successes.push(result.value)
              } else {
                const name = officeFiles[idx]?.name ?? 'Office document'
                console.error(`Failed to extract Office document ${name}`, result.reason)
                notice(
                  t('chat.readOfficeFailed', 'Failed to read Office document "{name}": {error}')
                    .replace('{name}', name)
                    .replace('{error}', result.reason instanceof Error ? result.reason.message : 'unknown error'),
                )
              }
            })
            if (successes.length > 0) {
              handleCreateOfficeMentionables(successes)
            }
          })
        }
        if (textAttachmentFiles.length > 0) {
          void Promise.allSettled(textAttachmentFiles.map((file) => fileToMentionableTextAttachment(file))).then((results) => {
            const successes: MentionableTextAttachment[] = []
            results.forEach((result, idx) => {
              if (result.status === 'fulfilled') {
                successes.push(result.value)
              } else {
                const name = textAttachmentFiles[idx]?.name ?? 'text file'
                console.error(`Failed to read text attachment ${name}`, result.reason)
                notice(
                  t('chat.readTextAttachmentFailed', 'Failed to read text file "{name}": {error}')
                    .replace('{name}', name)
                    .replace('{error}', result.reason instanceof Error ? result.reason.message : 'unknown error'),
                )
              }
            })
            if (successes.length > 0) {
              handleCreateTextAttachmentMentionables(successes)
            }
          })
        }
      },
      [
        enableAttachments,
        handleCreateImageMentionables,
        handleCreateOfficeMentionables,
        handleCreatePdfMentionables,
        handleCreateTextAttachmentMentionables,
        t,
      ],
    )

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          contentEditableRef.current?.focus()
        },
        focusEnd: () => {
          const editor = editorRef.current
          if (!editor) return
          contentEditableRef.current?.focus()
          editor.update(() => $getRoot().selectEnd(), { discrete: true })
        },
        insertText: (text: string) => {
          if (!editorRef.current) return

          editorRef.current.update(
            () => {
              const selection = $getSelection()
              if ($isRangeSelection(selection)) {
                selection.insertText(text)
              } else {
                // If no selection, insert at the end
                const root = $getRoot()
                root.selectEnd()
                const newSelection = $getSelection()
                if ($isRangeSelection(newSelection)) {
                  newSelection.insertText(text)
                }
              }
            },
            { discrete: true },
          )

          // Focus the editor after inserting
          contentEditableRef.current?.focus()
        },
        insertSkill: (skill: ChatSelectedSkill) => {
          if (!editorRef.current) return

          editorRef.current.update(
            () => {
              const skillNode = $createSkillNode(skill.name, skill)
              const spacer = $createTextNode(' ')
              const selection = $getSelection()
              if ($isRangeSelection(selection)) {
                selection.insertNodes([skillNode, spacer])
              } else {
                const root = $getRoot()
                root.selectEnd()
                const newSelection = $getSelection()
                if ($isRangeSelection(newSelection)) {
                  newSelection.insertNodes([skillNode, spacer])
                }
              }
            },
            { discrete: true },
          )

          contentEditableRef.current?.focus()
        },
        appendText: (text: string) => {
          if (!editorRef.current) return

          editorRef.current.update(
            () => {
              const root = $getRoot()
              root.selectEnd()
              const selection = $getSelection()
              if ($isRangeSelection(selection)) {
                selection.insertText(text)
              }
            },
            { discrete: true },
          )

          contentEditableRef.current?.focus()
        },
        replaceText: (text: string) => {
          if (!editorRef.current) return

          editorRef.current.update(
            () => {
              const root = $getRoot()
              root.clear()
              const paragraph = $createParagraphNode()
              if (text) {
                paragraph.append($createTextNode(text))
              }
              root.append(paragraph)
              paragraph.selectEnd()
            },
            { discrete: true },
          )

          contentEditableRef.current?.focus()
        },
        submit: () => {
          handleSubmit()
        },
        uploadFiles: (files: File[]) => {
          handleUploadFiles(files)
        },
      }),
      [handleSubmit, handleUploadFiles],
    )

    const handleMentionNodeMutation = useCallback(
      (mutations: NodeMutations<MentionNode>) => {
        const destroyedMentionableKeys: string[] = []
        const addedMentionables: SerializedMentionable[] = []
        let hasDanglingLightweightBlockToken = false
        mutations.forEach((mutation) => {
          const mentionable = mutation.node.getMentionable()
          const mentionableKey = getMentionableKey(mentionable)

          if (mutation.mutation === 'destroyed') {
            if (suppressedDestroyedMentionableKeysRef.current.has(mentionableKey)) {
              suppressedDestroyedMentionableKeysRef.current.delete(mentionableKey)
              return
            }

            const nodeWithSameMentionable = editorRef.current?.read(() =>
              $nodesOfType(MentionNode).find((node) => getMentionableKey(node.getMentionable()) === mentionableKey),
            )

            if (!nodeWithSameMentionable) {
              // remove mentionable only if it's not present in the editor state
              destroyedMentionableKeys.push(mentionableKey)
            }
          } else if (mutation.mutation === 'created') {
            if (mentionable.type === 'block' && typeof mentionable.content !== 'string') {
              const existsInMentionables = latestMentionablesRef.current.some(
                (m) => getMentionableKey(serializeMentionable(m)) === mentionableKey,
              )
              if (!existsInMentionables) {
                hasDanglingLightweightBlockToken = true
              }
              return
            }

            if (
              latestMentionablesRef.current.some((m) => getMentionableKey(serializeMentionable(m)) === mentionableKey) ||
              addedMentionables.some((m) => getMentionableKey(m) === mentionableKey)
            ) {
              // do nothing if mentionable is already added
              return
            }

            addedMentionables.push(mentionable)
          }
        })

        if (hasDanglingLightweightBlockToken) {
          notice('Block reference pasted as text. Please reselect the block.')
        }

        if (destroyedMentionableKeys.length > 0 && onDeleteFromAll) {
          destroyedMentionableKeys.forEach((mentionableKey) => {
            const mentionable = effectiveMentionables.find((m) => getMentionableKey(serializeMentionable(m)) === mentionableKey)
            if (mentionable) {
              onDeleteFromAll(mentionable)
            }
          })
        }

        if (!onDeleteFromAll || addedMentionables.length > 0) {
          replaceMentionables(
            latestMentionablesRef.current
              .filter((m) => !destroyedMentionableKeys.includes(getMentionableKey(serializeMentionable(m))))
              .concat(addedMentionables.map((m) => deserializeMentionable(m, app)).filter((v) => !!v)),
          )
        }
      },
      [app, effectiveMentionables, onDeleteFromAll, replaceMentionables],
    )

    const handleSkillNodeMutation = useCallback(
      (mutations: NodeMutations<SkillNode>) => {
        if (!enableSkills || !setSelectedSkills) {
          return
        }

        const destroyedSkillNames: string[] = []
        const addedSkills: ChatSelectedSkill[] = []

        mutations.forEach((mutation) => {
          const skill = mutation.node.getSkill()
          if (mutation.mutation === 'destroyed') {
            if (suppressedDestroyedSkillNamesRef.current.has(skill.name)) {
              suppressedDestroyedSkillNamesRef.current.delete(skill.name)
              return
            }

            const nodeWithSameSkill = editorRef.current?.read(() =>
              $nodesOfType(SkillNode).find((node) => node.getSkill().name === skill.name),
            )

            if (!nodeWithSameSkill) {
              destroyedSkillNames.push(skill.name)
            }
            return
          }

          if (
            effectiveSelectedSkills.some((selectedSkill) => selectedSkill.name === skill.name) ||
            addedSkills.some((selectedSkill) => selectedSkill.name === skill.name)
          ) {
            return
          }

          addedSkills.push(skill)
        })

        if (destroyedSkillNames.length === 0 && addedSkills.length === 0) {
          return
        }

        setSelectedSkills(effectiveSelectedSkills.filter((skill) => !destroyedSkillNames.includes(skill.name)).concat(addedSkills))
      },
      [effectiveSelectedSkills, enableSkills, setSelectedSkills],
    )

    useEffect(() => {
      const editor = editorRef.current
      if (!editor || !isEditorReady) return

      const mirrorTypes = mentionDisplayMode === 'inline' ? INLINE_MENTIONABLE_TYPES : []
      const reservedAssistantQuoteNumbers = new Set(
        inlineMentionables.flatMap((mentionable) =>
          (mentionable.type === 'assistant-quote' || mentionable.type === 'block') && mentionable.annotationNumber !== undefined
            ? [mentionable.annotationNumber]
            : [],
        ),
      )
      let fallbackAssistantQuoteNumber = 0
      const getFallbackAssistantQuoteNumber = () => {
        do {
          fallbackAssistantQuoteNumber += 1
        } while (reservedAssistantQuoteNumbers.has(fallbackAssistantQuoteNumber))
        reservedAssistantQuoteNumbers.add(fallbackAssistantQuoteNumber)
        return fallbackAssistantQuoteNumber
      }
      const mentionablesToMirror = inlineMentionables
        .filter((mentionable) => mirrorTypes.includes(mentionable.type))
        .map((mentionable) => ({
          mentionable,
          assistantQuoteNumber:
            mentionable.type === 'assistant-quote'
              ? (mentionable.annotationNumber ?? getFallbackAssistantQuoteNumber())
              : mentionable.type === 'block'
                ? mentionable.annotationNumber
                : undefined,
        }))
      const mentionablesByKey = new Map(
        mentionablesToMirror.map((entry) => [getMentionableKey(serializeMentionable(entry.mentionable)), entry]),
      )

      const shouldMoveCursor = contentEditableRef.current === (contentEditableRef.current?.ownerDocument ?? document).activeElement

      updateLexicalFromExternalState(editor, contentEditableRef.current, () => {
        const mirrorTypeSet = new Set(INLINE_MENTIONABLE_TYPES)
        $nodesOfType(MentionNode).forEach((node) => {
          const mentionable = node.getMentionable()
          if (!mirrorTypeSet.has(mentionable.type)) return
          const mentionableKey = getMentionableKey(mentionable)
          const desiredEntry = mentionablesByKey.get(mentionableKey)
          if (!desiredEntry) {
            suppressedDestroyedMentionableKeysRef.current.add(mentionableKey)
            const prevSibling = node.getPreviousSibling()
            if (prevSibling && $isTextNode(prevSibling) && prevSibling.getTextContent() === ' ') {
              prevSibling.remove()
            } else {
              const nextSibling = node.getNextSibling()
              if (nextSibling && $isTextNode(nextSibling) && nextSibling.getTextContent() === ' ') {
                nextSibling.remove()
              }
            }
            node.remove()
            return
          }

          node.updateMentionName(getInlineMentionName(desiredEntry.mentionable, desiredEntry.assistantQuoteNumber))
        })

        if (mentionablesToMirror.length === 0) return

        const existingKeys = new Set($nodesOfType(MentionNode).map((node) => getMentionableKey(node.getMentionable())))
        const root = $getRoot()
        let paragraphNode = root.getFirstChild()
        if (!paragraphNode || !$isParagraphNode(paragraphNode)) {
          const created = $createParagraphNode()
          root.append(created)
          paragraphNode = created
        }
        const paragraph = paragraphNode as ParagraphNode
        const cursorSelection = $getSelection()
        const canInsertAtCursor = $isRangeSelection(cursorSelection) && cursorSelection.isCollapsed()

        let didInsert = false
        mentionablesToMirror.forEach(({ mentionable, assistantQuoteNumber: quoteNumber }) => {
          const serialized = serializeMentionable(mentionable)
          const mentionableKey = getMentionableKey(serialized)
          if (existingKeys.has(mentionableKey)) return

          const mentionNode = $createMentionNode(getInlineMentionName(mentionable, quoteNumber), serialized)
          const spacer = $createTextNode(' ')
          if (canInsertAtCursor) {
            cursorSelection.insertNodes([mentionNode, spacer])
          } else {
            paragraph.append(mentionNode)
            paragraph.append(spacer)
          }
          didInsert = true
        })

        if (!shouldMoveCursor) return
        const selection = $getSelection()
        if (!selection || !$isRangeSelection(selection) || !selection.isCollapsed()) {
          return
        }
        const anchorNode = selection.anchor.getNode()
        const anchorTopLevel = anchorNode.getTopLevelElement()
        if (anchorTopLevel && anchorTopLevel !== paragraph) return
        if (selection.anchor.offset !== 0 || anchorNode.getPreviousSibling()) {
          return
        }
        const hasUserText = paragraph.getChildren().some((node: LexicalNode) => {
          if ($isMentionNode(node)) return false
          return node.getTextContent().trim().length > 0
        })
        if (hasUserText) return
        const hasMentionables = paragraph.getChildren().some((node: LexicalNode) => $isMentionNode(node))
        if (!didInsert && !hasMentionables) return
        paragraph.selectEnd()
      })
    }, [inlineMentionables, isEditorReady, getInlineMentionName, mentionDisplayMode])

    useEffect(() => {
      if (!enableSkills) return

      const editor = editorRef.current
      if (!editor || !isEditorReady || !setSelectedSkills) return

      const skillsToMirror = mentionDisplayMode === 'inline' ? effectiveSelectedSkills : []
      const skillsByName = new Map(skillsToMirror.map((skill) => [skill.name, skill] as const))

      const shouldMoveCursor = contentEditableRef.current === (contentEditableRef.current?.ownerDocument ?? document).activeElement

      updateLexicalFromExternalState(editor, contentEditableRef.current, () => {
        $nodesOfType(SkillNode).forEach((node) => {
          const skill = node.getSkill()
          if (skillsByName.has(skill.name)) return

          suppressedDestroyedSkillNamesRef.current.add(skill.name)
          const prevSibling = node.getPreviousSibling()
          if (prevSibling && $isTextNode(prevSibling) && prevSibling.getTextContent() === ' ') {
            prevSibling.remove()
          } else {
            const nextSibling = node.getNextSibling()
            if (nextSibling && $isTextNode(nextSibling) && nextSibling.getTextContent() === ' ') {
              nextSibling.remove()
            }
          }
          node.remove()
        })

        if (skillsToMirror.length === 0) return

        const existingNames = new Set($nodesOfType(SkillNode).map((node) => node.getSkill().name))
        const root = $getRoot()
        let paragraphNode = root.getFirstChild()
        if (!paragraphNode || !$isParagraphNode(paragraphNode)) {
          const created = $createParagraphNode()
          root.append(created)
          paragraphNode = created
        }
        const paragraph = paragraphNode as ParagraphNode
        const insertBefore = paragraph.getFirstChild()

        let didInsert = false
        skillsToMirror.forEach((skill) => {
          if (existingNames.has(skill.name)) return

          const skillNode = $createSkillNode(skill.name, skill)
          const spacer = $createTextNode(' ')
          if (insertBefore) {
            insertBefore.insertBefore(spacer)
            insertBefore.insertBefore(skillNode)
          } else {
            paragraph.append(skillNode)
            paragraph.append(spacer)
          }
          didInsert = true
        })

        if (!shouldMoveCursor) return
        const selection = $getSelection()
        if (!selection || !$isRangeSelection(selection) || !selection.isCollapsed()) {
          return
        }
        const anchorNode = selection.anchor.getNode()
        const anchorTopLevel = anchorNode.getTopLevelElement()
        if (anchorTopLevel && anchorTopLevel !== paragraph) return
        if (selection.anchor.offset !== 0 || anchorNode.getPreviousSibling()) {
          return
        }
        const hasUserText = paragraph.getChildren().some((node: LexicalNode) => {
          if ($isMentionNode(node) || $isSkillNode(node)) return false
          return node.getTextContent().trim().length > 0
        })
        if (hasUserText) return
        const hasTokens = paragraph.getChildren().some((node: LexicalNode) => $isMentionNode(node) || $isSkillNode(node))
        if (!didInsert && !hasTokens) return
        paragraph.selectEnd()
      })
    }, [effectiveSelectedSkills, enableSkills, isEditorReady, mentionDisplayMode, setSelectedSkills])

    const handleSelectMentionableForBadge = useCallback(
      (mentionable: Mentionable) => {
        if (mentionDisplayMode !== 'badge') return
        const mentionableKey = getMentionableKey(serializeMentionable(mentionable))
        if (mentionables.some((existing) => getMentionableKey(serializeMentionable(existing)) === mentionableKey)) {
          return
        }
        setMentionables([...mentionables, mentionable])
      },
      [mentionDisplayMode, mentionables, setMentionables],
    )

    const handleSelectSkill = useCallback(
      (skill: { name: string; description: string; path: string }) => {
        if (!enableSkills || !setSelectedSkills) {
          return
        }

        const nextSkill: ChatSelectedSkill = {
          name: skill.name,
          description: skill.description,
          path: skill.path,
        }

        if (effectiveSelectedSkills.some((selectedSkill) => selectedSkill.name === nextSkill.name)) {
          return
        }

        setSelectedSkills([...effectiveSelectedSkills, nextSkill])
      },
      [effectiveSelectedSkills, enableSkills, setSelectedSkills],
    )

    const handleEditorBackgroundMouseDown = useCallback(
      (event: ReactMouseEvent<HTMLDivElement>) => {
        onEditorBackgroundMouseDown?.(event)

        const editorRoot = contentEditableRef.current
        const editor = editorRef.current
        if (!editorRoot || !editor) return

        // Only handle clicks on the contentEditable background itself.
        // This keeps normal caret placement when clicking on real text nodes.
        if (event.target !== editorRoot) return

        requestAnimationFrame(() => {
          editorRoot.focus()
          editor.update(() => {
            $getRoot().selectEnd()
          })
        })
      },
      [onEditorBackgroundMouseDown],
    )

    const initialEditorState = useMemo(() => {
      if (!initialSerializedEditorState) {
        return undefined
      }

      return (editor: LexicalEditor) => {
        try {
          editor.setEditorState(editor.parseEditorState(initialSerializedEditorState))
        } catch (error) {
          // Defensive: a malformed serialized state shouldn't break the input box.
          console.warn('Failed to restore chat input editor state', error)
        }
      }
    }, [initialSerializedEditorState])

    useEffect(() => {
      if (appliedReplacementVersionRef.current === replacementVersion) {
        return
      }
      const editor = editorRef.current
      if (!editor || !isEditorReady) {
        return
      }
      appliedReplacementVersionRef.current = replacementVersion

      try {
        if (!initialSerializedEditorState) {
          updateLexicalFromExternalState(
            editor,
            contentEditableRef.current,
            () => {
              const root = $getRoot()
              root.clear()
              root.append($createParagraphNode())
            },
            { discrete: true },
          )
          return
        }
        setLexicalStateFromExternalState(editor, contentEditableRef.current, editor.parseEditorState(initialSerializedEditorState))
      } catch (error) {
        console.warn('Failed to replace chat input editor state', error)
      }
    }, [initialSerializedEditorState, isEditorReady, replacementVersion])

    const lexicalPlugins = useMemo(
      () => ({
        onEnter: {
          onVaultChat: handleSubmit,
        },
      }),
      [handleSubmit],
    )

    return (
      <div
        className={`topos-agent-message-input-core${className ? ` ${className}` : ''}${disabled ? ' topos-agent-is-disabled' : ''}`}
        onMouseDown={handleEditorBackgroundMouseDown}
      >
        <LexicalContentEditable
          initialEditorState={initialEditorState}
          editorRef={editorRef}
          contentEditableRef={contentEditableRef}
          onChange={onChange}
          onTextContentChange={onTextContentChange}
          onEnter={handleSubmit}
          enterKeyCreatesNewline={settings.chatOptions.enterKeyCreatesNewline ?? false}
          onFocus={onFocus}
          onKeyDown={onKeyDown}
          onMentionNodeMutation={handleMentionNodeMutation}
          onSkillNodeMutation={enableSkills ? handleSkillNodeMutation : undefined}
          onCreateImageMentionables={enableAttachments ? handleCreateImageMentionables : undefined}
          onPasteFiles={enableAttachments ? handleUploadFiles : undefined}
          enableAttachments={enableAttachments}
          editable={!disabled}
          contentClassName={contentClassName}
          mentionDisplayMode={mentionDisplayMode}
          onSelectMentionable={handleSelectMentionableForBadge}
          mentionMenuMode={mentionMenuMode}
          currentChatMode={currentChatMode}
          chatModeOptions={chatModeOptions}
          onSelectChatMode={onSelectChatMode}
          skills={enableSkills ? skills : undefined}
          selectedSkillNames={enableSkills ? selectedSkillNames : undefined}
          onSelectSkill={enableSkills ? handleSelectSkill : undefined}
          onRunSlashCommand={onRunSlashCommand}
          nativeSlashCommands={nativeSlashCommands}
          snippets={snippets}
          onCreateSnippetsFile={onCreateSnippetsFile}
          onMentionMenuToggle={onMentionMenuToggle}
          mentionMenuPlacement={mentionMenuPlacement}
          mentionMenuContainerRef={mentionMenuContainerRef}
          autoFocus={autoFocus}
          plugins={lexicalPlugins}
        />
      </div>
    )
  },
)

MessageInputCore.displayName = 'MessageInputCore'

export default memo(MessageInputCore)
