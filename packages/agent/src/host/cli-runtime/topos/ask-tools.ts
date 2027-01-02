import type { ToposTool } from './tool.ts'
import { textResult } from './tool.ts'
import { validateAskUserQuestionArgs } from '../../../core/agent/ask-user-question.ts'

/** Puts the questions to the person; `null` when the run was stopped instead. */
export type AskQuestions = (callId: string, signal: AbortSignal) => Promise<unknown>

/** The tools that only concern the conversation itself. */
export const conversationTools = (ask: AskQuestions): ToposTool[] => [
  {
    name: 'ask_user_question',
    description:
      'Ask the user one or more structured questions when you are blocked by missing information that cannot be inferred from context or the vault. Group related questions in one call. Use sparingly, never to confirm trivial actions. Prefer concrete options over free text. The app adds an "Other" choice with a text field to every question with options, so do not add one; what is typed there comes back as `otherText`. Answers to free_text questions are optional and may be empty.',
    parameters: {
      type: 'object',
      properties: {
        questions: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['id', 'prompt', 'inputType'],
            properties: {
              id: { type: 'string', description: 'Keys the answer; unique among the questions.' },
              prompt: { type: 'string', description: 'The question shown to the user.' },
              inputType: { type: 'string', enum: ['free_text', 'single_select', 'multi_select'] },
              options: {
                type: 'array',
                minItems: 2,
                description: 'For single_select and multi_select only.',
                items: { type: 'object', required: ['id', 'label'], properties: { id: { type: 'string' }, label: { type: 'string' } } },
              },
            },
          },
        },
      },
      required: ['questions'],
    },
    executionMode: 'sequential',
    onlyLooks: true,
    async run(input, signal, callId) {
      const checked = validateAskUserQuestionArgs(input)
      if (!checked.ok) throw new Error(checked.error)
      const answer = await ask(callId, signal)
      if (answer === null) throw new Error('The user put the questions away.')
      return textResult(JSON.stringify(answer))
    },
  },
  {
    name: 'todo_write',
    description:
      'Update the todo list of this conversation, which the user sees. Use it for tasks of three steps or more. Each call replaces the whole list; [] clears it. At most one item is in_progress; mark items completed as soon as they are.',
    parameters: {
      type: 'object',
      properties: {
        todos: {
          type: 'array',
          items: {
            type: 'object',
            required: ['content', 'status'],
            properties: {
              content: { type: 'string', description: 'The work to do, as an action phrase.' },
              status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
            },
          },
        },
      },
      required: ['todos'],
    },
    onlyLooks: true,
    run: async () => textResult('The list is updated.'),
  },
]
