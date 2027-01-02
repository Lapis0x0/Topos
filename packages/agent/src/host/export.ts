import type { FileSystem } from '@topos/core/shared'
import { buildExportFileBaseName, conversationToMarkdown } from '../core/conversations/export.ts'
import type { ChatMessage } from '../types/chat.ts'
import type { ExportOptions } from '../shared/remote.ts'

const FOLDER = 'Exports'

/** Writes the conversation to a new note under `Exports`, and gives its path. */
export async function exportToNote(
  fs: FileSystem,
  conversation: { id: string; title: string },
  messages: readonly ChatMessage[],
  options: ExportOptions,
): Promise<string> {
  const now = new Date()
  const markdown = conversationToMarkdown(conversation, messages, { ...options, exportedAtIso: now.toISOString() })
  const base = `${FOLDER}/${buildExportFileBaseName(conversation.title, now)}`
  let path = `${base}.md`
  for (let index = 2; await fs.stat(path); index++) path = `${base} (${index}).md`
  await fs.mkdir(FOLDER)
  await fs.write(path, new TextEncoder().encode(markdown))
  return path
}
