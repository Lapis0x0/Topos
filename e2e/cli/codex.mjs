#!/usr/bin/env node
/**
 * Codex's app server, played back: each turn answers with the next one of
 * `codex.jsonl`, recorded from the real program with `record.mjs`, whatever
 * was asked. A message that says 慢 is answered slowly, so there is time to
 * stop it; one that says 计划 has a plan written down first. `改 <path> <from> => <to>`
 * changes a file with a shell command, and `调用 <tool> <json>` calls one of
 * Topos's own tools. Threads are kept beside the vault's cache, so they are
 * there after a restart as Codex's own are.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'

const recording = readFileSync(new URL('./codex.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
const recorded = (turn) => recording.filter((line) => JSON.parse(line).turn === turn)
const turnsRecorded = Math.max(...recording.map((line) => JSON.parse(line).turn))

const folder = `${process.cwd()}/.topos/cache/fake-codex`
mkdirSync(folder, { recursive: true })
const load = (id) => JSON.parse(readFileSync(`${folder}/${id}.json`, 'utf8'))
const save = (thread) => writeFileSync(`${folder}/${thread.id}.json`, JSON.stringify(thread))

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

const MODELS = [
  { id: 'small', displayName: 'Small', efforts: ['low', 'high'], isDefault: true },
  { id: 'large', displayName: 'Large', efforts: ['low', 'high', 'max'], isDefault: false },
].map(({ efforts, ...model }) => ({
  ...model,
  model: model.id,
  description: '',
  hidden: false,
  supportedReasoningEfforts: efforts.map((reasoningEffort) => ({ reasoningEffort, description: '' })),
  defaultReasoningEffort: 'high',
  inputModalities: ['text', 'image'],
}))

const answered = new Map()
let running = null

/** Codex writes its plan down with a tool of its own; the recordings have none. */
function writePlan(threadId, turnId) {
  const plan = [
    { step: 'Read the notes', status: 'completed' },
    { step: 'Write the summary', status: 'in_progress' },
    { step: 'Link it', status: 'pending' },
  ]
  const call_id = randomUUID()
  for (const item of [
    { type: 'function_call', name: 'update_plan', arguments: JSON.stringify({ plan }), call_id },
    { type: 'function_call_output', call_id, output: 'Plan updated' },
  ])
    send({ method: 'rawResponseItem/completed', params: { threadId, turnId, item } })
}

/** Codex runs a command: what it does to a file, nobody is told. */
async function changeFile(threadId, turnId, [, path, from, to]) {
  const item = { type: 'commandExecution', id: randomUUID(), command: `sed -i 's/${from}/${to}/' ${path}`, cwd: process.cwd() }
  send({ method: 'item/started', params: { threadId, turnId, item: { ...item, status: 'inProgress', commandActions: [] } } })
  const file = `${process.cwd()}/${path}`
  writeFileSync(file, readFileSync(file, 'utf8').replaceAll(from, to))
  await wait(50)
  send({
    method: 'item/completed',
    params: { threadId, turnId, item: { ...item, status: 'completed', commandActions: [], aggregatedOutput: '', exitCode: 0 } },
  })
}

let requests = 1000

async function callTool(threadId, turnId, [, tool, json]) {
  const call_id = randomUUID()
  send({
    method: 'rawResponseItem/completed',
    params: { threadId, turnId, item: { type: 'function_call', name: tool, arguments: json, call_id } },
  })
  const id = requests++
  send({ method: 'item/tool/call', id, params: { threadId, turnId, callId: call_id, tool, arguments: JSON.parse(json) } })
  const { contentItems } = await new Promise((done) => answered.set(id, done))
  send({
    method: 'rawResponseItem/completed',
    params: { threadId, turnId, item: { type: 'function_call_output', call_id, output: contentItems[0].text } },
  })
}

async function play(thread, params, turnId) {
  const slow = JSON.stringify(params.input).includes('慢')
  const run = (running = { turnId, stopped: false })
  const user = { type: 'userMessage', id: randomUUID(), clientId: params.clientUserMessageId, content: params.input }
  const turn = { id: turnId, items: [user], status: 'inProgress', error: null }
  thread.turns.push(turn)
  if (JSON.stringify(params.input).includes('计划')) writePlan(thread.id, turnId)
  const said = params.input.map(({ text = '' }) => text).join('\n')
  const change = /^改 (\S+) (.+) => (.+)$/m.exec(said)
  if (change) await changeFile(thread.id, turnId, change)
  const call = /^调用 (\w+) (\{.*\})$/m.exec(said)
  if (call) await callTool(thread.id, turnId, call)
  for (const line of recorded(((thread.turns.length - 1) % turnsRecorded) + 1)) {
    const { after, message } = JSON.parse(
      line.replaceAll('{thread}', thread.id).replaceAll('{turn}', turnId).replaceAll('{vault}', process.cwd()),
    )
    await wait(slow ? 300 : Math.min(after, 40))
    if (run.stopped) {
      turn.status = 'interrupted'
      send({ method: 'turn/completed', params: { threadId: thread.id, turn: { ...turn, items: [] } } })
      break
    }
    if (message.method === 'item/completed') turn.items.push(message.params.item)
    send(message)
    if (message.id !== undefined) await new Promise((done) => answered.set(message.id, done))
  }
  if (!run.stopped) turn.status = 'completed'
  save(thread)
}

const METHODS = {
  initialize: () => ({ userAgent: 'codex/0.0.0', codexHome: folder, platformFamily: 'unix', platformOs: 'linux' }),
  'model/list': () => ({ data: MODELS, nextCursor: null }),
  'config/read': () => ({ config: { model: 'small', model_reasoning_effort: 'high' } }),
  'skills/list': () => ({ data: [] }),
  'thread/start': ({ cwd }) => {
    const thread = { id: randomUUID(), cwd, turns: [], status: { type: 'idle' } }
    save(thread)
    return { thread, model: 'small', reasoningEffort: 'high' }
  },
  'thread/resume': ({ threadId }) => ({ thread: load(threadId), model: 'small', reasoningEffort: 'high' }),
  'thread/read': ({ threadId }) => ({ thread: load(threadId) }),
  'thread/name/set': () => ({}),
  'turn/start': (params) => {
    const id = randomUUID()
    setImmediate(play, load(params.threadId), params, id)
    return { turn: { id, items: [], status: 'inProgress', error: null } }
  },
  'turn/interrupt': () => {
    if (running) running.stopped = true
    return {}
  },
}

createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params, result } = JSON.parse(line)
  if (method === undefined) return answered.get(id)?.(result)
  if (id === undefined) return
  const respond = METHODS[method]
  send(respond ? { id, result: respond(params) } : { id, error: { code: -32601, message: `no ${method}` } })
})
