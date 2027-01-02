import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { AgentTools } from '@topos/core/host'
import type { CliRuntimeId } from '../../core/cli-runtime/types.ts'
import type { ChatMessage } from '../../types/chat.ts'
import { ToolCallResponseStatus } from '../../types/tool-call.types.ts'
import { createCliRuntimeCoordinator } from '../cli-runtime/coordinator.ts'
import { ToolBox } from './tool-box.ts'

/**
 * Whether each CLI really gets the tools: one of them answers with a number
 * nobody can guess, and the CLI has to say it. It talks to the models and
 * spends the person's quota, so it runs only by hand:
 *
 *     TOPOS_REAL_CLIS=codex,claude-code pnpm vitest run real-clis
 *
 * TOPOS_REAL_MODEL picks a model for these conversations.
 */
const CLIS = (process.env.TOPOS_REAL_CLIS ?? '').split(',').filter(Boolean) as CliRuntimeId[]

const said = (messages: readonly ChatMessage[]) =>
  messages.map((message) => (message.role === 'assistant' ? message.content : '')).join('\n')

describe.skipIf(CLIS.length === 0)('the tools in a real CLI', () => {
  it.concurrent.each(CLIS)('reach %s', { timeout: 60_000 }, async (runtimeId) => {
    const vaultPath = await mkdtemp(join(tmpdir(), 'topos-cli-'))
    await writeFile(join(vaultPath, 'note.md'), 'Nothing of interest.')
    const root = new Context()
    await root.use(AgentTools)
    const number = String(Math.floor(1e8 + Math.random() * 9e8))
    let calls = 0
    root.agentTools.register({
      name: 'vault_number',
      title: { en: 'Number', zh: '数' },
      description: 'Tells the number of this vault.',
      input: { type: 'object', properties: {} },
      kind: 'read',
      run: async () => {
        calls++
        return { text: number }
      },
    })
    const tools = new ToolBox(root, vaultPath, async () => undefined)
    const files = new Map<string, unknown>()
    const coordinator = await createCliRuntimeCoordinator({
      topos: { create: () => assert.fail('not one of the CLIs') },
      host: {
        vaultPath,
        files: { read: async (name) => files.get(name) ?? null, write: async (name, value) => void files.set(name, value) },
        getCliPath: () => undefined,
        recordEdit: async () => undefined,
        tools,
      },
    })
    const scope = coordinator.createScope()
    try {
      const conversation = scope.createConversationRuntime(runtimeId)
      await conversation.ensureReady()
      const modelId = process.env.TOPOS_REAL_MODEL
      if (modelId) await conversation.updateConfiguration({ modelId })
      const content = 'Call the tool vault_number and answer with only the number it gives.'
      const states: string[] = []
      const approve = async () => {
        const { messages, sessionRef } = conversation.getSnapshot()
        const pending = messages.flatMap((message) => (message.role === 'tool' ? message.toolCalls : []))
        const asked = pending.find(({ response }) => response.status === ToolCallResponseStatus.PendingApproval)
        if (asked && sessionRef) await scope.chatRuntimeActions.approveTool({ conversation: sessionRef, toolCallId: asked.request.id })
      }
      const ended = new Promise<void>((done) => {
        conversation.subscribe(() => {
          const { runState } = conversation.getSnapshot()
          if (states.at(-1) !== runState) states.push(runState)
          // Antigravity asks without saying whose tool it is, so the person has to answer
          if (runState === 'waiting_for_approval' && runtimeId === 'antigravity') setTimeout(() => void approve())
          else if (['completed', 'error', 'aborted', 'waiting_for_approval'].includes(runState)) done()
        })
      })
      const userMessage = { role: 'user' as const, id: 'one', content: null, promptContent: content, mentionables: [] }
      const sent = conversation.sendTurn({ userMessage, content })
      await Promise.race([sent.then(() => ended), new Promise((done) => setTimeout(done, 50_000))])
      const { messages, error } = conversation.getSnapshot()
      expect(error ?? null).toBeNull()
      // the app's own tools are not asked about
      if (runtimeId !== 'antigravity') expect(states).not.toContain('waiting_for_approval')
      expect(calls).toBeGreaterThan(0)
      expect(said(messages)).toContain(number)
    } finally {
      await scope.dispose()
      await coordinator.dispose()
      await tools.dispose()
    }
  })
})
