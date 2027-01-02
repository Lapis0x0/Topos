import type { ChatAssistantMessage, ChatMessage, ChatToolMessage, ChatUserMessage } from '../../types/chat.ts'
import type { ContentPart } from '../../types/llm/request.ts'
import type { Mentionable } from '../../types/mentionable.ts'
import { getToolCallArgumentsText, ToolCallResponseStatus, type ToolCallResponse } from '../../types/tool-call.types.ts'
import { editorStateToPlainText } from '../../components/chat-view/chat-input/utils/editor-state-to-plain-text.ts'

export function sanitizeExportFileBaseName(raw: string): string {
  const cleaned = [...(raw.trim() || 'chat')]
    .map((ch) => ((ch.codePointAt(0) ?? 0) < 32 ? '_' : ch))
    .join('')
    .replace(/[<>:"/\\|?*#^[\]]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/g, '')
    .trim()
  return cleaned || 'chat'
}

export function buildExportFileBaseName(title: string, date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${sanitizeExportFileBaseName(title)} - ${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

const quoted = (value: string) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`

const plainText = (content: string | ContentPart[] | null): string =>
  !content ? '' : typeof content === 'string' ? content : content.map((part) => (part.type === 'text' ? part.text : '[image]')).join('')

function mentionableLine(m: Mentionable): string | null {
  switch (m.type) {
    case 'file':
      return `[[${m.file.path}]]`
    case 'folder':
      return `Folder: \`${m.folder.path}\``
    case 'local-folder':
      return `Local folder: \`${m.path}\``
    case 'block':
      return `Block in \`${m.file.path}\` (lines ${m.startLine}–${m.endLine})`
    case 'url':
      return `<${m.url}>`
    case 'web-selection':
      return `Web selection: [${m.title || m.url}](${m.url})`
    case 'assistant-quote':
      return 'Assistant quote'
    case 'image':
      return `Image: ${m.name}`
    case 'pdf':
      return `PDF: ${m.name}`
    case 'office':
    case 'text-attachment':
      return `${m.kind.toUpperCase()}: ${m.name}`
    default:
      return null
  }
}

function userLines(message: ChatUserMessage): string[] {
  const lines = ['## User', '']
  // what the person typed; a session that keeps only what was sent has that
  const body = (message.content ? editorStateToPlainText(message.content) : plainText(message.promptContent)).trim()
  if (body) lines.push(body, '')
  const refs = message.mentionables.flatMap((m) => mentionableLine(m) ?? [])
  if (refs.length) lines.push('**Referenced:**', ...refs.map((ref) => `- ${ref}`), '')
  if (message.selectedSkills?.length) {
    lines.push('**Skills:**', ...message.selectedSkills.map((skill) => `- ${skill.name} (\`${skill.path}\`)`), '')
  }
  return lines
}

const callout = (text: string) => text.split('\n').map((line) => `> ${line}`)

function assistantLines(message: ChatAssistantMessage, includeThinking: boolean): string[] {
  const thinking = includeThinking ? message.reasoning?.trim() : ''
  const content = message.content?.trim()
  if (!thinking && !content) return []
  return ['## Assistant', '', ...(thinking ? ['> [!note]- Thinking', ...callout(thinking), ''] : []), ...(content ? [content, ''] : [])]
}

function resultText(response: ToolCallResponse): string {
  if (response.status === ToolCallResponseStatus.Success) return response.data.text
  if (response.status === ToolCallResponseStatus.Error) return `Error: ${response.error}`
  return `(${response.status})`
}

/** A fence longer than any in `text`, so that a result holding one stays inside. */
const fence = (text: string) => '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([run]) => run.length + 1)))

const toolLines = (message: ChatToolMessage): string[] =>
  message.toolCalls.flatMap(({ request, response }) => {
    const args = getToolCallArgumentsText(request.arguments) ?? '(no arguments)'
    const result = resultText(response)
    return [
      `> [!example]- Tool: ${request.name}`,
      '> ',
      '> **Arguments:**',
      `> ${fence(args)}json`,
      ...callout(args),
      `> ${fence(args)}`,
      '> ',
      '> **Result:**',
      `> ${fence(result)}`,
      ...callout(result),
      `> ${fence(result)}`,
      '',
    ]
  })

export interface ConversationMarkdownOptions {
  exportedAtIso: string
  includeThinking: boolean
  includeToolCalls: boolean
}

/** A conversation as the Markdown of a note. */
export function conversationToMarkdown(
  conversation: { id: string; title: string },
  messages: readonly ChatMessage[],
  { exportedAtIso, includeThinking, includeToolCalls }: ConversationMarkdownOptions,
): string {
  const lines = [
    '---',
    `title: ${quoted(conversation.title.trim() || 'Chat')}`,
    'exported_from: Topos',
    `exported_at: ${exportedAtIso}`,
    `conversation_id: ${conversation.id}`,
    '---',
    '',
  ]
  for (const message of messages) {
    if (message.role === 'user') lines.push(...userLines(message))
    // what a subagent did is told by the turn that sent it
    else if (message.role === 'assistant') {
      if (!message.metadata?.cliSubagentParentCallId) lines.push(...assistantLines(message, includeThinking))
    } else if (includeToolCalls) lines.push(...toolLines(message))
  }
  return `${lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()}\n`
}
