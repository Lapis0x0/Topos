import { type InitialConfigType, type InitialEditorStateType, LexicalComposer } from '@lexical/react/LexicalComposer'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { EditorRefPlugin } from '@lexical/react/LexicalEditorRefPlugin'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin'
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import { $getRoot, type LexicalEditor, type SerializedEditorState } from 'lexical'
import { type RefObject, memo, useCallback, useEffect, useState } from 'react'

import { useApp } from '../../../contexts/app-context.tsx'
import { type LiteSkillEntry } from '../../../core/skills/skills.ts'
import { type SnippetEntry } from '../../../core/snippets/snippets.ts'
import type { ChatModeSelectValue } from '../../../core/agent/chat-mode.ts'
import { type MentionableFolder } from '../../../types/mentionable.ts'
import { type Mentionable, type MentionableImage } from '../../../types/mentionable.ts'
import { type SearchableMentionable, fuzzySearch, fuzzySearchFolders } from '../../../utils/fuzzy-search.ts'

import ObsidianFileDropPlugin from './plugins/drop/ObsidianFileDropPlugin.tsx'
import DragDropPaste from './plugins/image/DragDropPastePlugin.tsx'
import ImagePastePlugin from './plugins/image/ImagePastePlugin.tsx'
import AutoLinkMentionPlugin from './plugins/mention/AutoLinkMentionPlugin.tsx'
import { MentionNode } from './plugins/mention/MentionNode.ts'
import MentionPlugin from './plugins/mention/MentionPlugin.tsx'
import MentionSelectionHighlightPlugin from './plugins/mention/MentionSelectionHighlightPlugin.tsx'
import { SkillNode } from './plugins/mention/SkillNode.ts'
import SkillSlashPlugin, { type SlashCommand } from './plugins/mention/SkillSlashPlugin.tsx'
import NoFormatPlugin from './plugins/no-format/NoFormatPlugin.tsx'
import OnEnterPlugin from './plugins/on-enter/OnEnterPlugin.tsx'
import OnMutationPlugin, { type NodeMutations } from './plugins/on-mutation/OnMutationPlugin.tsx'
import AttachmentPastePlugin from './plugins/paste/AttachmentPastePlugin.tsx'
import PlainTextPastePlugin from './plugins/paste/PlainTextPastePlugin.tsx'
// templates feature removed

export type LexicalContentEditableProps = {
  editorRef: RefObject<LexicalEditor | null>
  contentEditableRef: RefObject<HTMLDivElement | null>
  onChange?: (content: SerializedEditorState) => void
  onTextContentChange?: (textContent: string) => void
  onEnter?: (evt: KeyboardEvent) => void
  enterKeyCreatesNewline?: boolean
  onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void
  onFocus?: () => void
  onMentionNodeMutation?: (mutations: NodeMutations<MentionNode>) => void
  onSkillNodeMutation?: (mutations: NodeMutations<SkillNode>) => void
  onCreateImageMentionables?: (mentionables: MentionableImage[]) => void
  onPasteFiles?: (files: File[]) => void
  initialEditorState?: InitialEditorStateType
  autoFocus?: boolean
  /**
   * When false, the Lexical editor rejects edits (streaming keep-alive).
   * Defaults to true.
   */
  editable?: boolean
  /**
   * When false, paste/drop attachment plugins are not mounted.
   * Defaults to true when attachment handlers are provided.
   */
  enableAttachments?: boolean
  contentClassName?: string
  searchResultByQuery?: (query: string) => SearchableMentionable[]
  onMentionMenuToggle?: (isOpen: boolean) => void
  mentionMenuContainerRef?: RefObject<HTMLElement | null>
  mentionMenuPlacement?: 'top' | 'bottom'
  mentionDisplayMode?: 'inline' | 'badge'
  onSelectMentionable?: (mentionable: Mentionable) => void
  mentionMenuMode?: 'direct-search' | 'entry'
  currentChatMode?: ChatModeSelectValue
  chatModeOptions?: readonly ChatModeSelectValue[]
  onSelectChatMode?: (mode: ChatModeSelectValue) => void
  skills?: LiteSkillEntry[]
  selectedSkillNames?: string[]
  onSelectSkill?: (skill: LiteSkillEntry) => void
  onRunSlashCommand?: (command: SlashCommand) => void
  nativeSlashCommands?: SlashCommand[]
  snippets?: SnippetEntry[]
  onCreateSnippetsFile?: () => void
  plugins?: {
    onEnter?: {
      onVaultChat: () => void
    }
    // templates feature removed
  }
}

/**
 * Patches `editor.setRootElement` to swallow the `Root element not registered`
 * error that Lexical throws while *detaching* a root element whose
 * `ownerDocument` has been reparented to a different window (a pop-out). On `setRootElement(null)`, Lexical's `removeRootElementEvents`
 * reads `prevRootElement.ownerDocument` — which now points at the new
 * document — and fails to find the original registration in
 * `rootElementsRegistered`.
 *
 * Caveat: this is not perfectly harmless. Lexical 0.17.1 tracks roots in a
 * `WeakMap<Document, number>` keyed by document, so the original document
 * still owns a `selectionchange` listener bound to the now-dead editor's
 * closure. We rely on ChatView rebuilding its React root on host migration
 * (see `ChatView.rebuild`) so a fresh LexicalEditor instance takes over;
 * the stale listener stays attached to the original document for that
 * document's lifetime. Acceptable: each pop-out leaks one listener, which
 * is dwarfed by the alternative (typing into the input being broken).
 *
 * The error message string targets Lexical 0.17.1; revisit if upgrading.
 *
 * The patch is idempotent per editor instance.
 */
const PATCHED_FLAG = '__toposSafeSetRootElementPatched'

function SafeSetRootElementPatchPlugin() {
  const [editor] = useLexicalComposerContext()

  useEffect(() => {
    const editorAsRecord = editor as unknown as Record<string, unknown>
    if (editorAsRecord[PATCHED_FLAG] === true) {
      return
    }

    const original = editor.setRootElement.bind(editor)
    editor.setRootElement = (next: HTMLElement | null) => {
      try {
        original(next)
      } catch (error) {
        // Only swallow the specific teardown failure: detaching (next === null)
        // with the exact Lexical 0.17.1 error string. Anything else rethrows.
        if (next === null && error instanceof Error && error.message === 'Root element not registered') {
          return
        }
        throw error
      }
    }
    editorAsRecord[PATCHED_FLAG] = true
  }, [editor])

  return null
}

function LexicalContentEditable({
  editorRef,
  contentEditableRef,
  onChange,
  onTextContentChange,
  onEnter,
  enterKeyCreatesNewline = false,
  onKeyDown,
  onFocus,
  onMentionNodeMutation,
  onSkillNodeMutation,
  onCreateImageMentionables,
  onPasteFiles,
  initialEditorState,
  autoFocus = false,
  editable = true,
  enableAttachments = true,
  contentClassName,
  searchResultByQuery,
  onMentionMenuToggle,
  mentionMenuContainerRef,
  mentionMenuPlacement = 'top',
  mentionDisplayMode = 'inline',
  onSelectMentionable,
  mentionMenuMode = 'direct-search',
  currentChatMode,
  chatModeOptions,
  onSelectChatMode,
  skills = [],
  selectedSkillNames = [],
  onSelectSkill,
  onRunSlashCommand,
  nativeSlashCommands,
  snippets = [],
  onCreateSnippetsFile,
  plugins,
}: LexicalContentEditableProps) {
  const app = useApp()
  const [activeFilePath, setActiveFilePath] = useState<string | null>(app.workspace.getActiveFile()?.path ?? null)
  const attachmentsEnabled = enableAttachments && (Boolean(onPasteFiles) || Boolean(onCreateImageMentionables))

  const initialConfig: InitialConfigType = {
    namespace: 'LexicalContentEditable',
    theme: {
      root: 'topos-agent-lexical-content-editable-root',
      paragraph: 'topos-agent-lexical-content-editable-paragraph',
    },
    nodes: [MentionNode, SkillNode],
    editorState: initialEditorState,
    editable,
    onError: (error) => {
      console.error(error)
    },
  }

  const defaultSearch = useCallback((query: string) => fuzzySearch(app, query, app.workspace.openableExtensions()), [app])
  const searchFoldersByQuery = useCallback((query: string): MentionableFolder[] => fuzzySearchFolders(app, query), [app])

  const resolvedSearch = useCallback(
    (query: string) => {
      void activeFilePath
      const searchFn = searchResultByQuery ?? defaultSearch
      return searchFn(query)
    },
    [activeFilePath, defaultSearch, searchResultByQuery],
  )

  /*
   * Using requestAnimationFrame for autoFocus instead of using editor.focus()
   * due to known issues with editor.focus() when initialConfig.editorState is set
   * See: https://github.com/facebook/lexical/issues/4460
   */
  useEffect(() => {
    if (autoFocus && editable) {
      requestAnimationFrame(() => {
        contentEditableRef.current?.focus()
        editorRef.current?.update(() => {
          $getRoot().selectEnd()
        })
      })
    }
  }, [autoFocus, contentEditableRef, editable, editorRef])

  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    editor.setEditable(editable)
  }, [editable, editorRef])

  useEffect(() => {
    const handleActiveLeafChange = () => {
      setActiveFilePath(app.workspace.getActiveFile()?.path ?? null)
    }
    return app.workspace.onActiveFileChange(handleActiveLeafChange)
  }, [app])

  return (
    <LexicalComposer initialConfig={initialConfig}>
      <SafeSetRootElementPatchPlugin />
      {/*
            There was two approach to make mentionable node copy and pasteable.
            1. use RichTextPlugin and reset text format when paste
              - so I implemented NoFormatPlugin to reset text format when paste
            2. use PlainTextPlugin and override paste command
              - PlainTextPlugin only pastes text, so we need to implement custom paste handler.
              - https://github.com/facebook/lexical/discussions/5112
           */}
      <RichTextPlugin
        contentEditable={
          <ContentEditable
            className={contentClassName ?? 'topos-agent-obsidian-textarea topos-agent-content-editable'}
            contentEditable={editable}
            aria-disabled={!editable}
            onFocus={onFocus}
            onKeyDown={onKeyDown}
            ref={contentEditableRef}
          />
        }
        ErrorBoundary={LexicalErrorBoundary}
      />
      <HistoryPlugin />
      <MentionPlugin
        searchResultByQuery={resolvedSearch}
        onMenuOpenChange={onMentionMenuToggle}
        menuContainerRef={mentionMenuContainerRef}
        placement={mentionMenuPlacement}
        mentionDisplayMode={mentionDisplayMode}
        onSelectMentionable={onSelectMentionable}
        menuMode={mentionMenuMode}
        currentChatMode={currentChatMode}
        chatModeOptions={chatModeOptions}
        onSelectChatMode={onSelectChatMode}
        searchFoldersByQuery={searchFoldersByQuery}
      />
      {(skills.length > 0 || snippets.length > 0 || onRunSlashCommand || onCreateSnippetsFile) && (
        <SkillSlashPlugin
          skills={skills}
          snippets={snippets}
          selectedSkillNames={selectedSkillNames}
          mentionDisplayMode={mentionDisplayMode}
          onMenuOpenChange={onMentionMenuToggle}
          menuContainerRef={mentionMenuContainerRef}
          placement={mentionMenuPlacement}
          onSelectSkill={onSelectSkill}
          onRunCommand={onRunSlashCommand}
          nativeCommands={nativeSlashCommands}
          onCreateSnippetsFile={onCreateSnippetsFile}
        />
      )}
      <OnChangePlugin
        onChange={(editorState, _editor) => {
          onChange?.(editorState.toJSON())
          if (onTextContentChange) {
            editorState.read(() => {
              const textContent = $getRoot().getTextContent()
              onTextContentChange(textContent)
            })
          }
        }}
      />
      {onEnter && editable && (
        <OnEnterPlugin onEnter={onEnter} onVaultChat={plugins?.onEnter?.onVaultChat} enterKeyCreatesNewline={enterKeyCreatesNewline} />
      )}
      <OnMutationPlugin
        nodeClass={MentionNode}
        onMutation={(mutations) => {
          onMentionNodeMutation?.(mutations)
        }}
      />
      <OnMutationPlugin
        nodeClass={SkillNode}
        onMutation={(mutations) => {
          onSkillNodeMutation?.(mutations)
        }}
      />
      <EditorRefPlugin editorRef={editorRef} />
      <NoFormatPlugin />
      <AutoLinkMentionPlugin />
      <MentionSelectionHighlightPlugin />
      {attachmentsEnabled && (
        <>
          <AttachmentPastePlugin onPasteFiles={onPasteFiles} />
          <ImagePastePlugin onCreateImageMentionables={onCreateImageMentionables} />
          <DragDropPaste onDropFiles={onPasteFiles} />
        </>
      )}
      <PlainTextPastePlugin />
      <ObsidianFileDropPlugin onDropFiles={attachmentsEnabled ? onPasteFiles : undefined} />
      {/* templates feature removed */}
    </LexicalComposer>
  )
}

export default memo(LexicalContentEditable)
