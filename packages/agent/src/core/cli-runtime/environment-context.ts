import type { App, TFile } from '../../platform/app.ts'

import type { InjectedContextPart } from '../../types/chat.ts'
import type { ContentPart } from '../../types/llm/request.ts'
import type { CurrentFileViewState } from '../../types/mentionable.ts'
import type { ChatProject } from '../../types/project.types.ts'
import { renderCurrentFilePointerInjection } from '../../utils/chat/contextual-injections/currentFilePointerContext.ts'
import { imageDataUrl } from '../../utils/llm/image.ts'

import { RUNTIME_CAPABILITIES } from './capabilities.ts'
import type { CliRuntimeId } from './types.ts'

const PROJECT_INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md']

/** The context as message content; an image that cannot be read is left out. */
const renderInjectedContext = async (parts: readonly InjectedContextPart[], app: App): Promise<ContentPart[]> => {
  const content: ContentPart[] = []
  for (const part of parts) {
    if (part.type === 'text') {
      content.push({ type: 'text', text: part.text })
      continue
    }
    const file = app.vault.getFileByPath(part.path)
    if (!file) continue
    try {
      const url = await imageDataUrl(app, file)
      content.push({ type: 'image_url', image_url: { url } })
    } catch (error) {
      console.warn('Failed to read context image', part.path, error)
    }
  }
  return content
}

export type BuildCliEnvironmentContextInput = {
  app: App
  runtimeId: CliRuntimeId
  currentFile: TFile | null
  currentFileViewState?: CurrentFileViewState
  /**
   * Whether this turn opens the conversation ({@link isFirstCliTurn}): only
   * then does the conversation-level context ride along.
   */
  firstTurn: boolean
  project?: ChatProject | null
  /** What the user wrote for every conversation. */
  systemPrompt?: string
}

/**
 * Whether a turn opens the conversation, and so carries the conversation-level
 * context: the user's global system prompt and, in a project, which project it
 * is. That context is sent once, unlike the per-turn environment snapshot it
 * rides along with: the CLI keeps every turn in its own session history, so
 * repeating it would pile up identical copies. ACP runtimes have no system
 * prompt to put it in, so the first turn is the one place every runtime
 * shares. It is fixed when the
 * conversation starts: a later edit to the global prompt, or moving the
 * conversation into a project, is not told.
 */
export const isFirstCliTurn = (messages: readonly { role: string; id: string }[], rewrittenMessageId?: string): boolean => {
  const firstUserMessage = messages.find((message) => message.role === 'user')
  return !firstUserMessage || firstUserMessage.id === rewrittenMessageId
}

/**
 * Tells a CLI agent which project the conversation belongs to. CLI agents
 * start at the vault root and are not restricted by the project's scope, so
 * this is guidance only: the folders to focus on, the project instruction
 * files below the root (the root ones the CLI already discovers itself).
 */
export const renderCliProjectContext = ({ app, project }: { app: App; project: ChatProject }): string => {
  const { include, exclude } = project.workspaceScope
  const scoped = project.workspaceScope.enabled
  const lines = [`This conversation belongs to the Topos project ${JSON.stringify(project.name)}.`]
  if (scoped && include.length > 0) {
    lines.push(`- Focus folders: ${include.join(', ')}. Work within them unless the user asks otherwise.`)
  }
  if (scoped && exclude.length > 0) {
    lines.push(`- Leave alone: ${exclude.join(', ')}.`)
  }
  const instructionFiles = include
    .flatMap((folder) => PROJECT_INSTRUCTION_FILES.map((name) => `${folder}/${name}`))
    .filter((path) => app.vault.getFileByPath(path) !== null)
  if (scoped && instructionFiles.length > 0) {
    lines.push(`- Project instructions, read before acting: ${instructionFiles.join(', ')}`)
  }
  return `<project>\n${lines.join('\n')}\n</project>`
}

/**
 * Capture the environment visible when a new CLI turn is submitted.
 * The returned parts become provider-owned turn content, so retries and
 * continuations retain the original snapshot instead of following later UI
 * focus changes.
 */
export const buildCliEnvironmentContext = async ({
  app,
  runtimeId,
  currentFile,
  currentFileViewState,
  firstTurn,
  project,
  systemPrompt = '',
}: BuildCliEnvironmentContextInput): Promise<ContentPart[]> => {
  const currentFileContext = currentFile
    ? renderCurrentFilePointerInjection({
        file: currentFile,
        viewState: currentFileViewState,
      })
    : []
  const parts = await renderInjectedContext(currentFileContext, app)
  if (firstTurn) {
    const conversationParts: ContentPart[] = []
    const customInstruction = systemPrompt.trim()
    if (customInstruction) {
      conversationParts.push({
        type: 'text',
        text: `<custom_instructions>\n${customInstruction}\n</custom_instructions>`,
      })
    }
    if (project) {
      conversationParts.push({
        type: 'text',
        text: renderCliProjectContext({ app, project }),
      })
    }
    parts.unshift(...conversationParts)
  }

  // Viewing an image file makes the current-file pointer contribute the
  // image itself. A runtime that takes no images would fail the whole turn
  // over context the user never attached, so drop just that part — the
  // pointer text naming the file still goes through.
  return RUNTIME_CAPABILITIES[runtimeId].supportsImageAttachments ? parts : parts.filter((part) => part.type !== 'image_url')
}
