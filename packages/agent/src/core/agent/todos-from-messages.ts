import type { ChatMessage } from '../../types/chat.ts'
import {
  ToolCallResponseStatus,
  getToolCallArgumentsObject,
  type ToolCallRequest,
  type ToolCallResponse,
} from '../../types/tool-call.types.ts'

export type TodoStatus = 'pending' | 'in_progress' | 'completed'

export type TodoItem = {
  content: string
  status: TodoStatus
}

/** The whole list as one tool call left it. */
type TodoWrite = { id: string; todos: readonly TodoItem[] }

const EMPTY: readonly TodoItem[] = Object.freeze([])

/** The todo list now, as the CLI's own tool calls in the conversation say. */
export function deriveTodosFromMessages(messages: ReadonlyArray<ChatMessage>): ReadonlyArray<TodoItem> {
  return readTodoWrites(messages).at(-1)?.todos ?? EMPTY
}

/**
 * The call that began the current batch of work: the first write after there
 * was no list, an empty one, or one with everything done. Writes within a
 * batch share it, so the panel opens itself once per batch and leaves alone
 * what the person closed.
 */
export function findTodoSeriesStartId(messages: ReadonlyArray<ChatMessage>): string | null {
  let start: string | null = null
  let previous: readonly TodoItem[] = EMPTY
  for (const { id, todos } of readTodoWrites(messages)) {
    if (previous.every((item) => item.status === 'completed')) start = id
    previous = todos
  }
  return start
}

/** The latest call, when it left everything done: the panel closes itself once for it. */
export function findLatestCompletedTodoWriteId(messages: ReadonlyArray<ChatMessage>): string | null {
  const last = readTodoWrites(messages).at(-1)
  return last && last.todos.length > 0 && last.todos.every((item) => item.status === 'completed') ? last.id : null
}

/**
 * Every successful write of the list, oldest first. Claude Code writes it
 * whole (`TodoWrite`, as Topos's own agent with `todo_write`) or task by task (`TaskCreate`, `TaskUpdate`), Codex
 * whole (`update_plan`).
 */
function readTodoWrites(messages: ReadonlyArray<ChatMessage>): TodoWrite[] {
  const writes: TodoWrite[] = []
  let tasks = new Map<string, TodoItem>()
  for (const message of messages) {
    if (message.role !== 'tool') continue
    for (const { request, response } of message.toolCalls) {
      if (response.status !== ToolCallResponseStatus.Success) continue
      const args = getToolCallArgumentsObject(request.arguments) ?? {}
      if (request.name === 'TodoWrite' || request.name === 'todo_write')
        writes.push({ id: request.id, todos: parseTodos(args.todos, 'content') })
      else if (request.name === 'update_plan') writes.push({ id: request.id, todos: parseTodos(args.plan, 'step') })
      else if (request.name === 'TaskCreate' || request.name === 'TaskUpdate') {
        if (request.name === 'TaskCreate' && [...tasks.values()].every((task) => task.status === 'completed')) tasks = new Map()
        if (!applyTask(tasks, request, response, args)) continue
        writes.push({ id: request.id, todos: [...tasks.values()] })
      }
    }
  }
  return writes
}

function applyTask(
  tasks: Map<string, TodoItem>,
  request: ToolCallRequest,
  response: Extract<ToolCallResponse, { status: ToolCallResponseStatus.Success }>,
  args: Record<string, unknown>,
): boolean {
  if (request.name === 'TaskCreate') {
    // "Task #3 created successfully: …"
    const id = /#(\w+)/.exec(response.data.text)?.[1]
    if (!id || typeof args.subject !== 'string') return false
    tasks.set(id, { content: args.subject, status: 'pending' })
    return true
  }
  const id = String(args.taskId)
  const task = tasks.get(id)
  if (!task) return false
  if (args.status === 'deleted') return tasks.delete(id)
  tasks.set(id, {
    content: typeof args.subject === 'string' ? args.subject : task.content,
    status: isTodoStatus(args.status) ? args.status : task.status,
  })
  return true
}

const isTodoStatus = (value: unknown): value is TodoStatus => value === 'pending' || value === 'in_progress' || value === 'completed'

function parseTodos(value: unknown, textKey: 'content' | 'step'): readonly TodoItem[] {
  if (!Array.isArray(value)) return EMPTY
  return value.flatMap((item: Record<string, unknown> | null) => {
    const content = item?.[textKey]
    const status = item?.status
    return typeof content === 'string' && content.trim() !== '' && isTodoStatus(status) ? [{ content, status }] : []
  })
}
