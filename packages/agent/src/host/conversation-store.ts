import { z } from 'zod'
import type { AgentFiles } from '../core/cli-runtime/cli-host.ts'
import { CLI_RUNTIME_IDS } from '../core/cli-runtime/types.ts'
import { patchEntry, type ConversationEntry, type ConversationPatch } from '../core/conversations/types.ts'

const FILE_NAME = 'conversations.json'

const runtimeId = z.enum(CLI_RUNTIME_IDS)

const entrySchema = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  isPinned: z.boolean().optional(),
  pinnedAt: z.number().optional(),
  projectId: z.string().optional(),
  sortKey: z.number(),
  cliSession: z.object({
    runtimeId,
    nativeSessionId: z.string(),
    sessionPathHint: z.string().optional(),
    profileId: z.string().optional(),
  }),
  cliModeByRuntime: z.partialRecord(runtimeId, z.enum(['ask', 'agent', 'plan'])).optional(),
  cliYoloByRuntime: z.partialRecord(runtimeId, z.boolean()).optional(),
})

const documentSchema = z.object({ version: z.literal(1), conversations: z.array(entrySchema) })

/** The list of conversations. What was said in them is with the CLIs. */
export class ConversationStore {
  private entries: Promise<Map<string, ConversationEntry>> | null = null

  constructor(
    private readonly files: AgentFiles,
    private readonly onChange: (entries: ConversationEntry[]) => void,
  ) {}

  async list(): Promise<ConversationEntry[]> {
    return [...(await this.load()).values()]
  }

  async get(id: string): Promise<ConversationEntry | undefined> {
    return (await this.load()).get(id)
  }

  put(entry: ConversationEntry): Promise<void> {
    return this.change((entries) => entries.set(entry.id, entry))
  }

  patch(patches: readonly { id: string; patch: ConversationPatch }[]): Promise<void> {
    return this.change((entries) => {
      for (const { id, patch } of patches) {
        const entry = entries.get(id)
        if (entry) entries.set(id, patchEntry(entry, patch))
      }
    })
  }

  /** Name the conversation, unless its title is no longer `expected`. */
  async retitle(id: string, expected: string, title: string): Promise<boolean> {
    let named = false
    await this.change((entries) => {
      const entry = entries.get(id)
      if (entry?.title !== expected) return
      entries.set(id, { ...entry, title })
      named = true
    })
    return named
  }

  remove(ids: readonly string[]): Promise<void> {
    return this.change((entries) => ids.forEach((id) => entries.delete(id)))
  }

  private load(): Promise<Map<string, ConversationEntry>> {
    if (this.entries) return this.entries
    const entries = this.files
      .read(FILE_NAME)
      .then((value) => new Map(value === null ? [] : documentSchema.parse(value).conversations.map((entry) => [entry.id, entry])))
    this.entries = entries
    // a list that could not be read is read again the next time it is asked for
    entries.catch(() => (this.entries = null))
    return entries
  }

  private async change(edit: (entries: Map<string, ConversationEntry>) => void): Promise<void> {
    const entries = await this.load()
    edit(entries)
    const conversations = [...entries.values()]
    this.onChange(conversations)
    await this.files.write(FILE_NAME, { version: 1, conversations })
  }
}
