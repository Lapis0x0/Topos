import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { AgentFiles } from '../../../core/cli-runtime/cli-host.ts'

export interface MessageEntry {
  type: 'message'
  id: string
  message: AgentMessage
}

/** Everything before `keptFrom` is in `summary` from here on. It is still there to be read. */
export interface CompactionEntry {
  type: 'compaction'
  id: string
  summary: string
  /** The first message the model still gets word for word, `null` when it gets none. */
  keptFrom: string | null
  tokensBefore: number
}

export type SessionEntry = MessageEntry | CompactionEntry

interface SessionDocument {
  version: 1
  entries: SessionEntry[]
}

const fileOf = (id: string) => `sessions/${id}.json`

/** What was said in one conversation, kept in Topos's own folder of the vault. */
export class Session {
  private constructor(
    readonly id: string,
    private readonly files: AgentFiles,
    private list: SessionEntry[],
  ) {}

  static create(files: AgentFiles): Session {
    return new Session(crypto.randomUUID(), files, [])
  }

  static async open(files: AgentFiles, id: string): Promise<Session> {
    if (!/^[\w-]+$/.test(id)) throw new Error(`There is no conversation ${id}.`)
    const document = (await files.read(fileOf(id))) as SessionDocument | null
    if (document?.version !== 1) throw new Error('This conversation is no longer there.')
    return new Session(id, files, document.entries)
  }

  get entries(): readonly SessionEntry[] {
    return this.list
  }

  add(entry: SessionEntry): Promise<void> {
    this.list = [...this.list, entry]
    return this.save()
  }

  /** Take back the entry and everything after it. */
  cutFrom(id: string): Promise<void> {
    const index = this.list.findIndex((entry) => entry.id === id)
    if (index < 0) throw new Error('The message is no longer there.')
    this.list = this.list.slice(0, index)
    return this.save()
  }

  /** What the model gets: the latest summary, and the messages since. */
  context(): AgentMessage[] {
    const at = this.list.findLastIndex((entry) => entry.type === 'compaction')
    if (at < 0) return this.messages(this.list)
    const { summary, keptFrom } = this.list[at] as CompactionEntry
    const from = keptFrom === null ? at : this.list.findIndex((entry) => entry.id === keptFrom)
    return [summaryMessage(summary), ...this.messages(this.list.slice(from))]
  }

  private messages(entries: readonly SessionEntry[]): AgentMessage[] {
    return entries.flatMap((entry) => (entry.type === 'message' ? [entry.message] : []))
  }

  private save(): Promise<void> {
    return this.files.write(fileOf(this.id), { version: 1, entries: this.list } satisfies SessionDocument)
  }
}

const summaryMessage = (summary: string): AgentMessage => ({
  role: 'user',
  content: `The conversation before this point was summarized to save space:\n\n<summary>\n${summary}\n</summary>`,
  timestamp: 0,
})
