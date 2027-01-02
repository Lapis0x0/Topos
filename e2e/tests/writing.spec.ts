import { resolve } from 'node:path'
import { startFakeModelServer, type FakeModelServer } from '../../packages/models/src/testing/index.ts'
import { caretAfter, editor, expect, stagePane, test as base, type ToposApp } from '../fixtures.ts'

/** The app with a model on this machine behind it, which says "Hello there" or, asked as `fake-endless`, does not stop. */
const test = base.extend<{ models: FakeModelServer & { use(model: string): Promise<void> } }>({
  models: async ({ app }, use) => {
    const server = await startFakeModelServer()
    const baseUrl = `${server.url}/v1`
    const choose = (model: string) =>
      app.page.evaluate(
        async ({ baseUrl, key, model }) => {
          const { config, remote } = window.topos!.root
          await remote.service('models').setSecrets('fake', { baseUrl, key, headers: [] })
          await config.update('models', {
            providers: [{ id: 'fake', name: 'Fake', preset: 'openai-compatible', api: 'openai-compatible', baseUrl }],
            chatModels: [{ providerId: 'fake', model }],
          })
        },
        { baseUrl, key: server.key, model },
      )
    await choose('fake-answer')
    await use({ ...server, requests: server.requests, use: choose })
    await server.stop()
  },
})

const gray = (app: ToposApp) => stagePane(app.page).locator('.topos-writing-suggestion')
const panel = (app: ToposApp) => stagePane(app.page).locator('.topos-writing-panel')
const button = (app: ToposApp, name: string) => stagePane(app.page).locator(`.topos-writing-rewrite-controls [data-do="${name}"]`)

/** Select the line that has `text`, and open the actions on it. */
async function actionsOn(app: ToposApp, text: string) {
  const line = stagePane(app.page).locator('.cm-line', { hasText: text }).first()
  await line.click()
  await app.page.keyboard.press('Home')
  await app.page.keyboard.press('Shift+End')
  await stagePane(app.page).locator('.topos-writing-selection-button').hover()
  return (id: string) => stagePane(app.page).locator(`[data-action="${id}"]`)
}

test('Shift+Tab asks for a completion, Tab takes it, Escape does not', async ({ app, models }) => {
  const { page } = app
  await app.open('Welcome.md')
  await caretAfter(page, 'Last line.')
  await page.keyboard.press('Shift+Tab')
  await expect(gray(app)).toContainText('Hello there')
  await page.keyboard.press('Escape')
  await expect(gray(app)).toHaveCount(0)
  await expect(editor(page)).not.toContainText('Hello')
  await page.keyboard.press('Shift+Tab')
  await expect(gray(app)).toContainText('Hello there')
  await page.keyboard.press('Tab')
  await expect.poll(() => app.read('Welcome.md')).toMatch(/Last line\. ?Hello there\n/)
  expect(JSON.stringify(models.requests.at(-1)!.body)).toContain('the second note')
})

test('Shift+Tab still takes a list item back a level, until there is text before the caret', async ({ app, models }) => {
  const { page } = app
  await app.write('List.md', '- one\n  - two\n')
  await app.open('List.md')
  await editor(page).locator('.cm-line', { hasText: 'two' }).click()
  await page.keyboard.press('Home')
  const asked = models.requests.length
  await page.keyboard.press('Shift+Tab')
  await expect.poll(() => app.read('List.md')).toBe('- one\n- two\n')
  expect(models.requests.length).toBe(asked)
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Tab')
  await expect(gray(app)).toContainText('Hello there')
})

test('completes and asks in a card of a whiteboard, which stays open', async ({ app, models }) => {
  const { page } = app
  const node = { id: 'a', type: 'text', x: 100, y: 100, w: 320, h: 200, text: 'Ants.' }
  await app.write('Board.yoloboard', JSON.stringify({ version: 1, camera: { x: 0, y: 0, scale: 1 }, nodes: [node], edges: [] }))
  await app.open('Board.yoloboard')
  await stagePane(page)
    .locator('.topos-whiteboard-viewport')
    .dblclick({ position: { x: 200, y: 150 } })
  const card = stagePane(page).locator('.topos-whiteboard-editor .cm-content')
  await card.locator('.cm-line', { hasText: 'Ants.' }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Tab')
  await expect(gray(app)).toContainText('Hello there')
  await page.keyboard.press('Tab')
  await expect(card).toContainText('Hello there')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('@')
  await panel(app).locator('textarea').fill('What is this?')
  await page.keyboard.press('Enter')
  await expect(panel(app)).toContainText('Hello there')
  expect(JSON.stringify(models.requests.at(-1)!.body)).toContain('Ants.')
  await page.keyboard.press('Escape')
  await expect(panel(app)).toHaveCount(0)
  await expect(card).toBeFocused()
})

test('a rewrite is written only when it is accepted, as one step to undo', async ({ app, models }) => {
  const { page } = app
  await app.open('Target.md')
  const rewrite = async () => {
    await (await actionsOn(app, 'Target body.'))('custom-rewrite').click()
    await panel(app).locator('textarea').fill('Greet instead')
    await page.keyboard.press('Enter')
    await expect(stagePane(page).locator('.topos-writing-candidate')).toHaveText('Hello there')
  }
  await rewrite()
  expect(JSON.stringify(models.requests.at(-1)!.body)).toContain('Greet instead')
  await button(app, 'original').click()
  await expect(editor(page)).toContainText('Target body.')
  await button(app, 'reject').click()
  await expect(button(app, 'accept')).toHaveCount(0)
  await expect(editor(page)).toContainText('Target body.')
  await rewrite()
  expect(await app.read('Target.md')).toContain('Target body.')
  await button(app, 'accept').click()
  await expect.poll(() => app.read('Target.md')).toBe('# Target\n\nHello there\n')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => app.read('Target.md')).toBe('# Target\n\nTarget body.\n')
})

test('dragging the bar under a selection asks for a longer text', async ({ app, models }) => {
  const { page } = app
  await app.open('Target.md')
  await actionsOn(app, 'Target body.')
  const handle = (await stagePane(page).locator('.topos-writing-length-handle').boundingBox())!
  const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2]
  const asked = models.requests.length
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 90, { steps: 6 })
  await page.mouse.up()
  await expect(stagePane(page).locator('.topos-writing-candidate')).toHaveText('Hello there')
  expect(models.requests.length).toBe(asked + 1)
  await button(app, 'accept').click()
  await expect.poll(() => app.read('Target.md')).toBe('# Target\n\nHello there\n')
})

test('Quick Ask answers beside the note, and the answer can go into it', async ({ app, models }) => {
  const { page } = app
  await app.open('Welcome.md')
  await caretAfter(page, 'Last line.')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('@')
  await panel(app).locator('textarea').fill('What is this?')
  await page.keyboard.press('Enter')
  await expect(panel(app)).toContainText('Hello there')
  await panel(app).locator('[data-do="insert"]').click()
  await expect.poll(() => app.read('Welcome.md')).toMatch(/Last line\.\n\nHello there\n/)
  expect(await app.read('Welcome.md')).not.toContain('@')
  expect(JSON.stringify(models.requests.at(-1)!.body)).toContain('What is this?')
})

test('Escape cuts the connection of what is being written', async ({ app, models }) => {
  const { page } = app
  await models.use('fake-endless')
  await app.open('Target.md')
  await caretAfter(page, 'Target body.')
  await page.keyboard.press('Shift+Tab')
  await expect(gray(app)).toContainText('1')
  const request = models.requests.at(-1)!
  await page.keyboard.press('Escape')
  await expect(gray(app)).toHaveCount(0)
  await expect.poll(() => request.cut).toBe(true)
})

test('in reading mode the selection can be asked about, not rewritten', async ({ app, models }) => {
  const { page } = app
  await app.open('Target.md')
  await stagePane(page).getByRole('button', { name: 'Reading' }).click()
  const box = (await stagePane(page).getByText('Target body.').boundingBox())!
  await page.mouse.click(box.x + 20, box.y + box.height / 2, { clickCount: 2 })
  await stagePane(page).locator('.topos-writing-selection-button').hover()
  await expect(stagePane(page).locator('[data-action="custom-rewrite"]')).toHaveCount(0)
  await stagePane(page).locator('[data-action="explain"]').click()
  await expect(panel(app)).toContainText('Hello there')
  expect(JSON.stringify(models.requests.at(-1)!.body)).toContain('Target')
})

base('without a model the way to one is shown', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await caretAfter(page, 'Target body.')
  await page.keyboard.press('Shift+Tab')
  await page.locator('.topos-notice').getByRole('button', { name: 'Choose a model' }).click()
  await expect(page.locator('.topos-settings-body[data-section="ai/models"]')).toBeVisible()
})

base('an action added in the settings is a command of its own, also after a restart', async ({ app }) => {
  const openSettings = async (section: string) => {
    await app.page.locator('.topos-settings-button').click()
    await app.page.locator(`.topos-settings-nav [data-section="${section}"]`).click()
  }
  await openSettings('ai')
  await app.page.locator('.topos-settings-tabs [data-value="ai/writing"]').click()
  const settings = app.page.locator('.topos-writing-settings')
  await settings.getByRole('button', { name: 'Configure' }).nth(1).click()
  const dialog = app.page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await dialog.getByRole('textbox').first().fill('Make it rhyme')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => app.read('.topos/config/writing.json').catch(() => '')).toContain('Make it rhyme')
  await app.restart()
  await openSettings('hotkeys')
  await expect(app.page.locator('.topos-hotkey', { hasText: 'Selected text: Make it rhyme' })).toBeVisible()
})

test('the completion can have a model of its own', async ({ app, models }) => {
  const { page } = app
  await page.evaluate(() =>
    window.topos!.root.config.update('models', {
      chatModels: ['fake-answer', 'fake-other'].map((model) => ({ providerId: 'fake', model })),
    }),
  )
  await page.locator('.topos-settings-button').click()
  await page.locator('.topos-settings-nav [data-section="ai"]').click()
  await page.locator('.topos-settings-tabs [data-value="ai/writing"]').click()
  await page.getByLabel('Completion model').selectOption({ label: 'fake-other' })
  await expect.poll(() => app.read('.topos/config/models.json')).toMatch(/"completion": \{[^}]*fake-other/)
  await page.keyboard.press('Escape')
  await app.open('Target.md')
  await caretAfter(page, 'Target body.')
  await page.keyboard.press('Shift+Tab')
  await expect(gray(app)).toContainText('Hello there')
  expect(models.requests.at(-1)!.body).toMatchObject({ model: 'fake-other' })
})

test('works in a note shown in a dialog, over the dialog', async ({ app, models }) => {
  const { page } = app
  await page.evaluate(() => void window.topos!.root.workspace.openModal('Target.md'))
  const dialog = page.locator('dialog[open]')
  const line = dialog.locator('.cm-line', { hasText: 'Target body.' })
  await line.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await dialog.locator('.topos-writing-selection-button').hover()
  // a click lands only on what is on top
  await dialog.locator('[data-action="explain"]').click()
  await expect(dialog.locator('.topos-writing-panel')).toContainText('Hello there')
  expect(JSON.stringify(models.requests.at(-1)!.body)).toContain('Target body.')
  await page.keyboard.press('Escape')
  await expect(dialog.locator('.topos-writing-panel')).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await expect(line).toBeVisible()
})

test('Quick Ask stays with its line while the note scrolls', async ({ app, models }) => {
  const { page } = app
  expect(models.requests).toEqual([])
  await app.write('Long.md', Array.from({ length: 60 }, (_, i) => `Line ${i}.\n`).join('\n'))
  await app.open('Long.md')
  await (await actionsOn(app, 'Line 6.'))('custom-ask').click()
  const gap = async () => {
    const line = (await stagePane(page).locator('.cm-line', { hasText: 'Line 6.' }).boundingBox())!
    return Math.round((await panel(app).boundingBox())!.y - line.y)
  }
  await expect.poll(gap).toBeGreaterThan(0)
  const before = await gap()
  const scroller = stagePane(page).locator('.cm-scroller').first()
  await scroller.evaluate((element) => (element.scrollTop += 80))
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(80)
  await expect.poll(gap).toBe(before)
})

/** The chat beside the note, with the CLI that plays recordings back. */
async function chatOf(app: ToposApp) {
  await app.write('.topos/cache/agent/cli-paths.json', JSON.stringify({ codex: resolve(import.meta.dirname, '../cli/codex.mjs') }))
  await app.page.evaluate(() => window.topos!.root.config.update('agent', { chatOptions: { lastAgent: 'cli:codex' } }))
  const view = app.page.locator('.topos-agent-chat-view')
  return {
    input: view.locator('.topos-agent-chat-footer [contenteditable="true"]'),
    questions: view.locator('.topos-agent-chat-messages-user .topos-agent-user-message-card-content'),
  }
}

// the input box drops a selection handed to `ctx.agent.compose`, unless it is sent at once
test.fixme('"Add to chat" puts the selection in the input box, where it stays when the note is clicked', async ({ app }) => {
  const { page } = app
  const { input, questions } = await chatOf(app)
  await app.open('Target.md')
  await (await actionsOn(app, 'Target body.'))('add-to-chat').click()
  await expect(input).toBeVisible({ timeout: 15_000 })
  await stagePane(page).locator('.cm-line', { hasText: 'Target body.' }).click()
  await expect(input).toContainText('Target.md')
  await input.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('list the files')
  await page.keyboard.press('Enter')
  await expect(questions).toContainText('Target.md')
  await expect(questions).toContainText('list the files')
})

test('an action can send the selection to the chat at once, and leaves what is being written there', async ({ app }) => {
  const { page } = app
  await page.evaluate(() =>
    window.topos!.root.config.update('writing', {
      selectionActions: [{ id: 'list', label: 'List', instruction: 'list the files', mode: 'chat-send', enabled: true }],
    }),
  )
  const { input, questions } = await chatOf(app)
  await page.locator('[data-action="agent.open"]').click()
  await expect(input).toBeVisible({ timeout: 15_000 })
  await input.click()
  await page.keyboard.type('My own words')
  await app.open('Target.md')
  await (await actionsOn(app, 'Target body.'))('list').click()
  await expect(questions).toContainText('list the files')
  await expect(questions).not.toContainText('My own words')
  await expect(input).toContainText('My own words')
})

test('takes what was asked and answered along to the chat, after what is being written there', async ({ app, models }) => {
  const { page } = app
  const { input, questions } = await chatOf(app)
  await page.locator('[data-action="agent.open"]').click()
  await expect(input).toBeVisible({ timeout: 15_000 })
  await input.click()
  await page.keyboard.type('My own words')
  await app.open('Target.md')
  await (await actionsOn(app, 'Target body.'))('explain').click()
  await expect(panel(app)).toContainText('Hello there')
  const asked = models.requests.length
  await panel(app).locator('[data-do="chat"]').click()
  await expect(panel(app)).toHaveCount(0)
  await expect(input).toContainText(/My own words[^]*Explain in depth[^]*Hello there/)
  await expect(questions).toHaveCount(0)
  expect(models.requests.length).toBe(asked)
})
