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
    /** Once an answer is over, the text as it streamed in stays in the page beside it, out of sight. */
    tables: view.locator('.topos-agent-assistant-answer-item table').filter({ visible: true }),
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
  const { questions, answers, stop, tables, view } = chat(app.page)
  await chat(app.page).say('list the files')
  await expect(questions).toHaveText(['list the files'])
  await expect(tables).toContainText('bg-test', { timeout: 15_000 })
  await expect(stop).toHaveCount(0)

  await chat(app.page).say('make a file')
  // the command, and not the request around it until it is asked for
  const asked = view.locator('.topos-agent-toolcall-content')
  await expect(asked).toContainText('touch /tmp/topos-record.txt')
  await expect(asked).not.toContainText('threadId')
  await asked.locator('.topos-agent-toolcall-full-request').click()
  await expect(asked).toContainText('threadId')
  await view.locator('.topos-agent-toolcall-footer button').first().click()
  await expect(answers.last()).toContainText('好了')
  await expect(stop).toHaveCount(0)

  await app.restart()
  const again = chat(app.page)
  await expect(again.questions).toHaveText(['list the files', 'make a file'], { timeout: 15_000 })
  await expect(again.answers.last()).toContainText('好了')
  await again.say('list them again')
  await expect(again.tables).toHaveCount(2)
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
  const { view, answers, stop, tables } = chat(app.page)
  const waiting = app.page.locator('[data-action="agent.open"] .topos-dot')
  const top = view.locator('.topos-agent-chat-history').first()
  await chat(app.page).say('list the files')
  await expect(tables).toHaveCount(1, { timeout: 15_000 })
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

test('takes along what is selected in the note beside it', async ({ app }) => {
  const { page } = app
  await app.write('garden.md', 'First line\n\nSecond line\n')
  await app.open('garden.md')
  await openChat(app)
  const { input } = chat(page)
  const note = page.locator('.topos-stage .cm-content')
  await note.click()
  await page.keyboard.press('ControlOrMeta+a')
  await expect(input).toContainText('garden.md')
  // the selection stays with the message while the chat is written in
  await chat(page).say('about this')
  await expect(chat(page).questions).toContainText('garden.md')
  await expect(input).toHaveText('')
})

test('is told in the settings where a CLI is', async ({ app }) => {
  const { page, read } = app
  await openChat(app)
  await page.locator('.topos-settings-button').click()
  await page.locator('.topos-settings-nav [data-section="ai"]').click()
  await page.locator('.topos-settings-tabs [data-value="ai/agent"]').click()
  const codex = page.locator('.topos-setting', { hasText: 'Codex' })
  await expect(codex).toContainText(CODEX)
  await codex.locator('input').fill('/nowhere/codex')
  await codex.locator('input').press('Enter')
  await expect(codex.locator('[data-tone="danger"]')).toBeVisible()
  expect(JSON.parse(await read('.topos/cache/agent/cli-paths.json'))).toEqual({ codex: '/nowhere/codex' })
})

test('opens the settings over the chat, and goes from tab to tab and into a form there', async ({ app }) => {
  const { page } = app
  await openChat(app)
  await chat(page).view.locator('button:has(.topos-agent-agent-switcher-name)').click()
  await page.locator('.topos-agent-agent-picker-footer button').click()
  const modal = page.locator('.topos-modal-page')
  await expect(modal.locator('.topos-settings-body')).toHaveAttribute('data-section', 'ai/agent')
  await modal.locator('.topos-settings-nav [data-section="general"]').click()
  await modal.locator('.topos-settings-nav [data-section="ai"]').click()
  await modal.locator('.topos-settings-tabs [data-value="ai/others"]').click()
  await modal.locator('.topos-settings-tabs [data-value="ai/models"]').click()
  await modal.locator('.topos-setting-card-head button').first().click()
  const dialog = page.locator('dialog.topos-dialog[open]')
  await dialog.locator('[data-preset="custom"]').click()
  await dialog.locator('input[inputmode="url"]').fill('http://127.0.0.1:9/v1')
  await dialog.locator('button[type="submit"]').click()
  await expect(dialog).toHaveCount(0)
  await expect(modal.locator('.topos-models-provider')).toHaveCount(1)

  // Escape closes what is in front, one at a time
  await modal.locator('.topos-models-row-actions button').first().click()
  await expect(dialog).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(modal).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  // what was behind it is still there
  await expect(page.locator('.topos-stage .topos-welcome')).toBeVisible()
})

test('quotes a part of an answer with a remark', async ({ app }) => {
  await openChat(app)
  const { view, input, stop, tables } = chat(app.page)
  await chat(app.page).say('list the files')
  await expect(tables).toHaveCount(1, { timeout: 15_000 })
  await expect(stop).toHaveCount(0)
  await tables.locator('td code').first().dblclick()
  await view.locator('.topos-agent-assistant-message-selectable > button').click()
  await app.page.keyboard.type('why this one')
  await app.page.keyboard.press('Enter')
  await expect(view.locator('.topos-agent-assistant-annotation-marker')).toHaveCount(1)
  await expect(input).toContainText('1')
})

test('marks what the AI changed in the note, to keep or take back place by place @smoke', async ({ app }) => {
  await app.write('plan.md', 'Every evening.\n\nIn between, untouched.\n\nThe end.')
  await openChat(app)
  await app.page.locator('.topos-files').getByText('plan', { exact: true }).click()
  const { stop, answers } = chat(app.page)
  await chat(app.page).say('改 plan.md Every evening. => After 1, 3 and 8 days.')
  await expect(answers.first()).toBeVisible({ timeout: 15_000 })
  await expect(stop).toHaveCount(0)
  const note = app.page.locator('.topos-markdown-editor')
  const choices = note.locator('.topos-markdown-pending-choice')
  await expect(note.locator('.topos-markdown-pending-removed')).toHaveText('Every evening.')
  await expect(note.locator('.topos-markdown-pending-added')).toHaveText('After 1, 3 and 8 days.')

  // what the person writes elsewhere is theirs
  await note.getByText('The end.').click()
  await app.page.keyboard.press('End')
  await app.page.keyboard.type(' Mine.')
  await expect(choices).toHaveCount(1)
  await expect.poll(() => app.read('plan.md')).toContain('The end. Mine.')

  // let the workspace write its layout
  await expect.poll(() => app.read(`.topos/workspace/${app.kind}.json`).catch(() => '')).toContain('plan.md')
  await app.page.waitForTimeout(800)
  await app.restart()
  const again = app.page.locator('.topos-markdown-pending-choice')
  await expect(again).toHaveCount(1, { timeout: 15_000 })
  await again.locator('button').nth(1).click()
  await expect(again).toHaveCount(0)
  await expect.poll(() => app.read('plan.md')).toBe('Every evening.\n\nIn between, untouched.\n\nThe end. Mine.')
})

test('marks what the AI put on a board, to keep or take back', async ({ app }) => {
  const card = (id: string, x: number, text: string) => ({ id, type: 'text', x, y: 0, w: 260, h: 156, text })
  const board = {
    version: 1,
    camera: { x: 0, y: 0, scale: 1 },
    nodes: [card('c-1', 0, 'Spacing'), card('c-2', 364, 'Practice')],
    edges: [],
  }
  await app.write('b.yoloboard', JSON.stringify(board))
  const read = async () => JSON.parse(await app.read('b.yoloboard')) as { nodes: { id: string; text: string }[]; edges: unknown[] }
  await openChat(app)
  await app.page.locator('.topos-files').getByText('b', { exact: true }).click()
  const edit = {
    path: 'b.yoloboard',
    create: [{ text: 'Why' }],
    update: [{ id: 'c-1', text: 'Days' }],
    connect: [{ from: 'c-1', to: 'c-2' }],
  }
  const bar = app.page.locator('.topos-whiteboard-pending')
  const { stop, answers } = chat(app.page)

  await chat(app.page).say(`调用 edit_board ${JSON.stringify(edit)}`)
  await expect(answers.first()).toBeVisible({ timeout: 15_000 })
  await expect(stop).toHaveCount(0)
  await expect(bar).toContainText(/1.*1.*1/)
  await bar.locator('.topos-button').first().click()
  await expect(bar).toHaveCount(0)
  await expect.poll(async () => (await read()).nodes.map(({ text }) => text)).toEqual(['Spacing', 'Practice'])
  expect((await read()).edges).toEqual([])
})
