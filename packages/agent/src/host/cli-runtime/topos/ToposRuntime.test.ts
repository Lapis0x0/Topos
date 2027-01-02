import { afterEach, describe, expect, it } from 'vitest'
import { fauxAssistantMessage as answer, fauxText as text, fauxThinking as thinking, fauxToolCall as call } from '@earendil-works/pi-ai'
import type { TranscriptContext } from '@earendil-works/pi-ai'
import type { CliPermissionProfileUpdate } from '../../../core/cli-runtime/types.ts'
import type { ChatToolMessage } from '../../../types/chat.ts'
import { ToolCallResponseStatus as Status } from '../../../types/tool-call.types.ts'
import { openTestVault } from './testing.ts'

type Vault = Awaited<ReturnType<typeof openTestVault>>
type Conversation = ReturnType<Vault['converse']>

let vault: Vault
afterEach(() => vault.close())

const AGENT: CliPermissionProfileUpdate = { mode: 'agent', yoloEnabled: false }
const YOLO: CliPermissionProfileUpdate = { mode: 'agent', yoloEnabled: true }

async function start(profile: CliPermissionProfileUpdate = AGENT, assistantId?: string): Promise<Conversation> {
  const conversation = vault.converse(assistantId)
  await conversation.controller.updatePermissionProfile(profile)
  await conversation.controller.ensureReady()
  return conversation
}

const calls = ({ controller }: Conversation) =>
  controller.getSnapshot().messages.flatMap((message) => (message.role === 'tool' ? (message as ChatToolMessage).toolCalls : []))
const answers = ({ controller }: Conversation) =>
  controller.getSnapshot().messages.flatMap((message) => (message.role === 'assistant' && message.content ? [message.content] : []))
const systemPrompt = (context: TranscriptContext) => JSON.stringify(context.messages[0])

describe('a conversation with the agent that comes with Topos', () => {
  it('streams an answer, and is there again after a restart', async () => {
    vault = await openTestVault()
    vault.model.setResponses([answer([thinking('Hm.'), text('Hello!')]), answer('Still here.')])
    const first = await start()
    await first.say('Hi', 'u1')
    await first.settled()
    const before = first.controller.getSnapshot()
    expect(before.messages).toMatchObject([
      { role: 'user', id: 'u1' },
      { role: 'assistant', content: 'Hello!', reasoning: 'Hm.', metadata: { generationState: 'completed' } },
    ])
    expect(before.contextUsage?.maxContextTokens).toBeGreaterThan(0)

    const again = vault.converse()
    await again.controller.hydrateSession(before.sessionRef!)
    await again.controller.ensureReady()
    expect(again.controller.getSnapshot().messages).toMatchObject([
      { role: 'user', id: 'u1', promptContent: 'Hi' },
      { role: 'assistant', content: 'Hello!', reasoning: 'Hm.' },
    ])
    await again.say('You there?')
    await again.settled()
    expect(answers(again)).toEqual(['Hello!', 'Still here.'])
  })

  it('changes a note once the person agrees, and keeps what it changed', async () => {
    vault = await openTestVault({ files: { 'Note.md': 'one\r\ntwo\r\n' } })
    vault.model.setResponses([
      answer([call('edit', { path: 'Note.md', edits: [{ oldText: 'two', newText: 'three' }] }, { id: 'c1' })], { stopReason: 'toolUse' }),
      answer('Done.'),
    ])
    const conversation = await start()
    await conversation.say('Change it')
    await conversation.settled()
    expect(conversation.controller.getSnapshot().runState).toBe('waiting_for_approval')
    // what would change is there to be seen before it does
    expect(calls(conversation)[0]!.request.metadata?.fileChangeRows?.[0]?.path).toBe('Note.md')
    expect(await vault.read('Note.md')).toBe('one\r\ntwo\r\n')

    conversation.controller.settleToolCard(
      'c1',
      (await conversation.runtime.respondApproval({ requestId: 'c1', decision: 'approve_once' }))!,
    )
    await conversation.settled()
    expect(await vault.read('Note.md')).toBe('one\r\nthree\r\n')
    expect(vault.edits).toEqual([{ path: 'Note.md', beforeContent: 'one\r\ntwo\r\n', afterContent: 'one\r\nthree\r\n' }])
    expect(answers(conversation)).toEqual(['Done.'])

    const again = vault.converse()
    await again.controller.hydrateSession(conversation.controller.getSnapshot().sessionRef!)
    expect(calls(again)).toEqual(calls(conversation))
    expect(calls(again)[0]!.response).toMatchObject({
      status: Status.Success,
      data: { metadata: { editSummary: { totalAddedLines: 1, totalRemovedLines: 1 } } },
    })
  })

  it('stops, leaving no question open', async () => {
    vault = await openTestVault()
    vault.model.setResponses([answer([call('bash', { command: 'echo hi' })], { stopReason: 'toolUse' })])
    const conversation = await start()
    await conversation.say('Run it')
    await conversation.settled()
    await conversation.controller.cancel()
    expect(conversation.controller.getSnapshot().runState).toBe('aborted')
    expect(calls(conversation)[0]!.response.status).toBe(Status.Aborted)
  })

  it('stops a command that runs', async () => {
    vault = await openTestVault()
    vault.model.setResponses([answer([call('bash', { command: 'sleep 30 && touch late' })], { stopReason: 'toolUse' })])
    const conversation = await start(YOLO)
    const started = Date.now()
    await conversation.say('Run it')
    await new Promise((done) => setTimeout(done, 300))
    await conversation.controller.cancel()
    expect(Date.now() - started).toBeLessThan(10_000)
    expect(conversation.controller.getSnapshot().runState).toBe('aborted')
  })

  it('sends a changed message again, forgetting what came after', async () => {
    vault = await openTestVault()
    const seen: string[] = []
    const reply = (words: string) => (context: TranscriptContext) => {
      seen.push(JSON.stringify(context.messages.filter(({ role }) => role !== 'system')))
      return answer(words)
    }
    vault.model.setResponses([reply('A'), reply('B'), reply('C')])
    const conversation = await start()
    await conversation.say('first', 'u1')
    await conversation.settled()
    await conversation.say('second', 'u2')
    await conversation.settled()
    await conversation.controller.rewriteTurn({
      sourceUserMessageId: 'u2',
      userMessage: { role: 'user', id: 'u2', content: null, promptContent: 'other', mentionables: [] },
      content: 'other',
    })
    await conversation.settled()
    expect(answers(conversation)).toEqual(['A', 'C'])
    expect(seen[2]).toContain('first')
    expect(seen[2]).toContain('other')
    expect(seen[2]).not.toContain('second')
  })

  it('summarizes the older messages when told to', async () => {
    vault = await openTestVault()
    let context = ''
    vault.model.setResponses([
      answer('A long story'),
      answer('The end'),
      answer('SUMMARY'),
      (given) => {
        context = JSON.stringify(given.messages)
        return answer('Yes')
      },
    ])
    const conversation = await start()
    for (const words of ['tell me a secret', 'go on']) {
      await conversation.say(words)
      await conversation.settled()
    }
    await conversation.controller.compact()
    expect(conversation.controller.getSnapshot()).toMatchObject({ isCompacting: false, compactionBoundaries: [{}] })
    await conversation.say('remember?')
    await conversation.settled()
    expect(context).toContain('SUMMARY')
    expect(context).not.toContain('tell me a secret')
    // the person still sees all of it
    expect(answers(conversation)).toEqual(['A long story', 'The end', 'Yes'])
  })

  it('makes room by itself when the context is too full for the model', async () => {
    vault = await openTestVault()
    vault.model.setResponses([
      answer('First'),
      answer([], { stopReason: 'error', errorMessage: 'prompt is too long: 210000 tokens > 200000 maximum' }),
      answer('SUMMARY'),
      answer('Second'),
    ])
    const conversation = await start()
    await conversation.say('one')
    await conversation.settled()
    await conversation.say('two')
    await conversation.settled()
    expect(conversation.controller.getSnapshot().runState).toBe('completed')
    expect(answers(conversation)).toEqual(['First', 'Second'])
    expect(conversation.controller.getSnapshot().compactionBoundaries).toHaveLength(1)
  })

  it('says what went wrong with the model', async () => {
    vault = await openTestVault()
    vault.model.setResponses([answer([], { stopReason: 'error', errorMessage: '401 invalid api key' })])
    const conversation = await start()
    await conversation.say('Hi')
    await conversation.settled()
    expect(conversation.controller.getSnapshot()).toMatchObject({ runState: 'error', error: '401 invalid api key' })
  })

  it('is the assistant it was started as', async () => {
    vault = await openTestVault({
      files: {
        'AGENTS.md': 'Dates are ISO.',
        'Topos/skills/poem/SKILL.md': '---\nname: poem\ndescription: Writes poems\n---\nRhyme.',
        'Topos/skills/tax/SKILL.md': '---\nname: tax\ndescription: Does taxes\n---\nCount.',
        'Topos/memory/global/MEMORY.md': '- [Cat](cat.md) — the cat',
        'Topos/memory/Poet/MEMORY.md': '- [Style](style.md) — haiku',
      },
      settings: {
        assistants: [
          {
            id: 'poet',
            name: 'Poet',
            systemPrompt: 'You are a poet.',
            modelId: 'faux/large',
            disabledTools: ['bash'],
            skills: { poem: { loadMode: 'always' }, tax: { enabled: false } },
            projectInstructions: true,
          },
        ],
      },
    })
    let prompt = ''
    let model = ''
    vault.model.setResponses([
      (context, _options, _state, used) => {
        prompt = systemPrompt(context)
        model = used.id
        return answer('Ok')
      },
    ])
    const conversation = await start(AGENT, 'poet')
    await conversation.say('Hi')
    await conversation.settled()
    expect(model).toBe('large')
    for (const part of ['You are a poet.', 'Dates are ISO.', 'Rhyme.', 'the cat', 'haiku']) expect(prompt).toContain(part)
    for (const part of ['Does taxes', '"name":"bash"']) expect(prompt).not.toContain(part)
    expect(prompt).toContain('"name":"edit"')
    expect(conversation.controller.getSnapshot().sessionRef?.profileId).toBe('poet')
  })
})
