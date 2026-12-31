import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test, type ToposApp } from '../fixtures.ts'

const CODEX = resolve(import.meta.dirname, '../cli/codex.mjs')

/** Have the chat talk to the Codex that plays recordings back, and open it. */
async function openChat({ page, write }: ToposApp) {
  await write('.topos/cache/agent/cli-paths.json', JSON.stringify({ codex: CODEX }))
  await write('.topos/config/agent.json', JSON.stringify({ chatOptions: { lastAgent: 'cli:codex' } }))
  await page.locator('[data-action="agent.open"]').click()
  await expect(chat(page).input).toBeVisible({ timeout: 15_000 })
}

function chat(page: Page) {
  const view = page.locator('.topos-agent-chat-view')
  return {
    view,
    input: view.locator('.topos-agent-chat-footer [contenteditable="true"]'),
    questions: view.locator('.topos-agent-chat-messages-user .topos-agent-user-message-card-content'),
    answers: view.locator('.topos-agent-assistant-answer-item'),
    stop: view.locator('.topos-agent-chat-user-input-submit-button-circle.topos-agent-is-stop'),
    async say(text: string) {
      await this.input.click()
      await page.keyboard.type(text)
      await page.keyboard.press('Enter')
    },
  }
}

test('talks with a CLI, asks before what it may not do alone, and goes on after a restart @smoke', async ({ app }) => {
  await openChat(app)
  const { questions, answers, stop, view } = chat(app.page)
  await chat(app.page).say('list the files')
  await expect(questions).toHaveText(['list the files'])
  await expect(answers.locator('table')).toContainText('bg-test')
  await expect(stop).toHaveCount(0)

  await chat(app.page).say('make a file')
  await view.locator('.topos-agent-toolcall-footer button').first().click()
  await expect(answers.last()).toContainText('好了')
  await expect(stop).toHaveCount(0)

  await app.restart()
  const again = chat(app.page)
  await expect(again.questions).toHaveText(['list the files', 'make a file'], { timeout: 15_000 })
  await expect(again.answers.last()).toContainText('好了')
  await again.say('list them again')
  await expect(again.answers.locator('table')).toHaveCount(2)
})

test('stops an answer', async ({ app }) => {
  await openChat(app)
  const { stop, answers } = chat(app.page)
  await chat(app.page).say('慢慢来')
  await expect(stop).toBeVisible()
  await stop.click()
  await expect(stop).toHaveCount(0)
  await expect(answers.locator('table')).toHaveCount(0)
})

test('lists what is at work on top, and marks the ribbon while it waits', async ({ app }) => {
  await openChat(app)
  const { view, answers, stop } = chat(app.page)
  const waiting = app.page.locator('[data-action="agent.open"] .topos-dot')
  const top = view.locator('.topos-agent-chat-history').first()
  await chat(app.page).say('list the files')
  await expect(answers.locator('table')).toBeVisible()
  await expect(stop).toHaveCount(0)
  await expect(waiting).toHaveCount(0)
  await expect(top.locator('[data-conversation-id]')).toHaveCount(1)
  await expect(top.locator('.topos-agent-chat-run-waiting')).toHaveCount(0)

  await chat(app.page).say('make a file')
  await expect(waiting).toBeVisible()
  await expect(top.locator('.topos-agent-chat-run-waiting')).toHaveCount(1)
  await expect(view.locator('[data-conversation-id]')).toHaveCount(1)
  await view.locator('.topos-agent-toolcall-footer button').first().click()
  await expect(answers.last()).toContainText('好了')
  await expect(waiting).toHaveCount(0)
  await expect(top.locator('.topos-agent-chat-run-waiting')).toHaveCount(0)
})

test('keeps the plan of the CLI above the input box', async ({ app }) => {
  await openChat(app)
  const { view, stop } = chat(app.page)
  const plan = view.locator('.topos-agent-todo-panel')
  await chat(app.page).say('先写个计划')
  await expect(plan.locator('.topos-agent-todo-panel-item')).toHaveText([/Read the notes/, /Write the summary/, /Link it/])
  await expect(stop).toHaveCount(0)
  await plan.locator('.topos-agent-todo-panel-close').click()
  await expect(plan).toHaveCount(0)
})
