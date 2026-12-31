import type { Context } from '@topos/cordis'
import type { FsChange } from '@topos/core/host'
import type { RecordedEdit } from '../core/cli-runtime/cli-host.ts'
import type { CliRuntime, CliRuntimeEvent } from '../core/cli-runtime/types.ts'
import { ToolCallResponseStatus } from '../types/tool-call.types.ts'

/** A change is noticed a moment after it is made, when the tool that made it may have ended. */
const NOTICED_WITHIN_MS = 1500

/**
 * The notes agents change without a word: by a shell command, or by a tool
 * whose CLI does not say what was in the file. A note changed outside Topos
 * while an agent's tool runs is taken for the agent's doing, and compared
 * with the text the index has of it.
 */
export class UnreportedEdits {
  private readonly running = new Set<string>()
  private lastEnded = -Infinity

  constructor(
    private readonly ctx: Context,
    private readonly record: (edit: RecordedEdit) => Promise<void>,
  ) {
    ctx.on('fs/changed', (changes) => this.look(changes))
  }

  follow(runtime: CliRuntime): void {
    const own = new Set<string>()
    const end = (id: string) => {
      if (own.delete(id)) this.lastEnded = Date.now()
      this.running.delete(id)
    }
    runtime.subscribe((event: CliRuntimeEvent) => {
      if (event.type === 'run_state' && event.state !== 'running') for (const id of [...own]) end(id)
      if (event.type !== 'message_upsert' || event.message.role !== 'tool') return
      for (const { request, response } of event.message.toolCalls) {
        if (response.status === ToolCallResponseStatus.Running) {
          own.add(request.id)
          this.running.add(request.id)
        } else {
          // some tools are told of only once they are done
          if (response.status === ToolCallResponseStatus.Success) own.add(request.id)
          end(request.id)
        }
      }
    })
  }

  private look(changes: readonly FsChange[]): void {
    if (this.running.size === 0 && Date.now() - this.lastEnded > NOTICED_WITHIN_MS) return
    for (const { kind, path, entryKind, origin } of changes) {
      if (origin !== 'external' || entryKind !== 'file' || !path.endsWith('.md') || (kind !== 'modify' && kind !== 'create')) continue
      const before = this.ctx.metadata.indexedText(path)
      if (before === null) continue
      this.ctx.fs.read(path).then(
        (bytes) => this.record({ path, beforeContent: before, afterContent: new TextDecoder().decode(bytes) }),
        () => undefined, // gone again
      )
    }
  }
}
