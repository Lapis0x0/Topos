import type { Page } from '@playwright/test'
import { caretAfter, editor, expect, stagePane, test as base, type ToposApp } from '../fixtures.ts'
import { startScriptedModel } from '../scripted-model.ts'

/** The app with a model that says and does what a scenario planned. */
const test = base.extend<{ model: Awaited<ReturnType<typeof startScriptedModel>> }>({
  model: async ({ app }, use) => {
    const model = await startScriptedModel()
    await app.page.evaluate(async (baseUrl) => {
      const { config, remote } = window.topos!.root
      await remote.service('models').setSecrets('fake', { baseUrl, key: 'sk-fake', headers: [] })
      await config.update('models', {
        providers: [{ id: 'fake', name: 'Fake', preset: 'openai-compatible', api: 'openai-compatible', baseUrl }],
        chatModels: [{ providerId: 'fake', model: 'scripted' }],
      })
    }, model.url)
    await use(model)
    await model.stop()
  },
})

const panel = (page: Page) => page.locator('.topos-writing-panel')
const input = (page: Page) => panel(page).locator('.topos-writing-composer [contenteditable="true"]')
const approval = (page: Page) => panel(page).locator('.topos-agent-toolcall-footer button')

async function mode(page: Page, name: 'ask' | 'agent' | 'agent-yolo' | 'continue') {
  await panel(page).locator('.topos-agent-chat-mode-select').click()
  await panel(page).locator(`[role="menuitemradio"][data-mode="${name}"]`).click()
}

async function ask(page: Page, question: string, how: 'ask' | 'agent' = 'ask') {
  await page.keyboard.type('@')
  await expect(input(page)).toBeFocused()
  if (how !== 'ask') await mode(page, how)
  await input(page).click()
  await page.keyboard.type(question)
  await page.keyboard.press('Enter')
}

/** Open the note on an empty line at its end. */
async function atTheEnd(app: ToposApp, line: string) {
  await app.open('Target.md')
  await caretAfter(app.page, line)
  await app.page.keyboard.press('Enter')
  await app.page.keyboard.press('Enter')
}

const change = { calls: [{ name: 'edit', input: { path: 'Target.md', edits: [{ oldText: 'Target body.', newText: 'A better body.' }] } }] }

test('asks the agent, which looks into other notes, and puts its answer into this one', async ({ app, model }) => {
  const { page } = app
  await atTheEnd(app, 'Target body.')
  model.plan({ calls: [{ name: 'read', input: { path: 'notes/Second.md' } }] }, { text: 'It says: second body.' })
  await ask(page, 'What is in Second?')
  await expect(panel(page)).toContainText('It says: second body.', { timeout: 15_000 })
  expect(JSON.stringify(model.asked.at(-1)!.messages)).toContain('Second body.')
  // it is told where the question is from, and can change nothing
  expect(JSON.stringify(model.asked[0]!.messages)).toContain('Target body.')
  expect(model.asked[0]!.tools!.map(({ function: { name } }) => name)).not.toContain('edit')
  await panel(page).getByText('It says: second body.').hover()
  await panel(page).getByRole('button', { name: 'Insert / Replace at cursor' }).click()
  await expect(panel(page)).toHaveCount(0)
  await expect.poll(() => app.read('Target.md')).toMatch(/Target body\.\n\nIt says: second body\.\n/)
})

test('lets the agent change the note once that is approved in the window', async ({ app, model }) => {
  const { page } = app
  await atTheEnd(app, 'Target body.')
  model.plan(change, { text: 'Done.' })
  await ask(page, 'Improve this note', 'agent')
  await expect(approval(page).first()).toBeVisible({ timeout: 15_000 })
  expect(await app.read('Target.md')).toContain('Target body.')
  await approval(page).first().click()
  await expect(panel(page)).toContainText('Done.')
  await expect.poll(() => app.read('Target.md')).toContain('A better body.')
  await expect(editor(page)).toContainText('A better body.')
})

test('the ready instructions are inside the window, wherever the caret is', async ({ app, model }) => {
  expect(model.asked).toEqual([])
  const { page } = app
  await page.setViewportSize({ width: 1100, height: 640 })
  await app.write('Long.md', Array.from({ length: 8 }, (_, i) => `Line ${i}.\n\n`).join('\n'))
  await app.open('Long.md')
  for (const line of ['Line 1.', 'Line 4.', 'Line 6.']) {
    await caretAfter(page, line)
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type('@')
    await expect(input(page)).toBeFocused()
    if (line === 'Line 1.') await mode(page, 'continue')
    const list = panel(page).locator('.topos-writing-presets')
    await expect(list).toBeVisible()
    await expect
      .poll(() =>
        list.evaluate((element) => {
          const { top, bottom } = element.getBoundingClientRect()
          return top >= 0 && bottom <= innerHeight
        }),
      )
      .toBe(true)
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
  }
})

test('goes on in the chat with the same conversation, while it is still being answered', async ({ app, model }) => {
  const { page } = app
  await atTheEnd(app, 'Target body.')
  model.plan({ text: 'On ', endless: true }, { text: 'The second answer.' })
  await ask(page, 'Tell me everything')
  await expect(panel(page)).toContainText('on and on and', { timeout: 15_000 })
  await panel(page).locator('[data-do="chat"]').click()
  await expect(panel(page)).toHaveCount(0)
  const view = page.locator('.topos-agent-chat-view')
  const questions = view.locator('.topos-agent-chat-messages-user .topos-agent-user-message-card-content')
  await expect(questions).toHaveText(['Tell me everything'], { timeout: 15_000 })
  const answer = view.locator('.topos-agent-assistant-answer-item').last()
  const length = (await answer.innerText()).length
  await expect.poll(async () => (await answer.innerText()).length).toBeGreaterThan(length)
  const stop = view.locator('.topos-agent-chat-user-input-submit-button-circle.topos-agent-is-stop')
  await stop.click()
  await expect(stop).toHaveCount(0)
  await view.locator('.topos-agent-chat-footer [contenteditable="true"]').click()
  await page.keyboard.type('And then?')
  await page.keyboard.press('Enter')
  await expect(answer).toContainText('The second answer.')
  expect(JSON.stringify(model.asked.at(-1)!.messages)).toContain('Tell me everything')
  expect(model.asked).toHaveLength(2)
})

test('the first Escape stops the agent, the next closes the window', async ({ app, model }) => {
  const { page } = app
  await atTheEnd(app, 'Target body.')
  model.plan({ text: 'On ', endless: true })
  await ask(page, 'Tell me everything')
  await expect(panel(page)).toContainText('on and on and', { timeout: 15_000 })
  await page.keyboard.press('Escape')
  await expect(panel(page).locator('.topos-agent-is-stop')).toHaveCount(0)
  await expect(panel(page)).toContainText('on and on and')
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(editor(page)).toBeFocused()
})

test('works in a card of a whiteboard, which stays open while a change is approved', async ({ app, model }) => {
  const { page } = app
  const node = { id: 'a', type: 'text', x: 60, y: 60, w: 320, h: 200, text: 'Ants.\n\n' }
  await app.write('Board.yoloboard', JSON.stringify({ version: 1, camera: { x: 0, y: 0, scale: 1 }, nodes: [node], edges: [] }))
  await app.open('Board.yoloboard')
  await stagePane(page)
    .locator('.topos-whiteboard-viewport')
    .dblclick({ position: { x: 200, y: 150 } })
  const card = stagePane(page).locator('.topos-whiteboard-editor .cm-content')
  await expect(card).toBeFocused()
  await page.keyboard.press('ControlOrMeta+End')
  model.plan(change, { text: 'Done.' })
  await ask(page, 'Improve the target', 'agent')
  await expect(approval(page).first()).toBeVisible({ timeout: 15_000 })
  await approval(page).first().click()
  await expect(panel(page)).toContainText('Done.')
  await expect.poll(() => app.read('Target.md')).toContain('A better body.')
  // until the answer is over, Escape stops it
  await expect(panel(page).locator('.topos-agent-is-stop')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(card).toBeFocused()
})

test('asks the assistant that was chosen, also the next time', async ({ app, model }) => {
  const { page } = app
  await page.evaluate(() =>
    window.topos!.root.config.update('assistants', {
      assistants: [
        { id: 'default', name: 'Topos', systemPrompt: '' },
        { id: 'rev', name: 'Reviewer', systemPrompt: 'Find the weak claims.' },
      ],
    }),
  )
  await atTheEnd(app, 'Target body.')
  await page.keyboard.type('@')
  await panel(page).getByRole('button', { name: 'Topos', exact: true }).click()
  await panel(page).getByRole('menuitemradio', { name: 'Reviewer' }).click()
  await expect(panel(page).getByRole('button', { name: 'Reviewer', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  model.plan({ text: 'None are weak.' })
  await ask(page, 'Look at this')
  await expect(panel(page)).toContainText('None are weak.', { timeout: 15_000 })
  expect(JSON.stringify(model.asked[0]!.messages[0])).toContain('Find the weak claims.')
})

test('a question can be changed and asked again in the window', async ({ app, model }) => {
  const { page } = app
  await atTheEnd(app, 'Target body.')
  model.plan({ text: 'The first answer.' }, { text: 'The second answer.' })
  await ask(page, 'One')
  await expect(panel(page)).toContainText('The first answer.', { timeout: 15_000 })
  await panel(page).locator('.topos-agent-user-message-card-content').click()
  await panel(page).locator('.topos-writing-conversation [contenteditable="true"]').click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('Two')
  await page.keyboard.press('Enter')
  await expect(panel(page)).toContainText('The second answer.', { timeout: 15_000 })
  await expect(panel(page)).not.toContainText('The first answer.')
})

test('Escape closes a menu first, and the mode that approves everything asks once', async ({ app, model }) => {
  const { page } = app
  await atTheEnd(app, 'Target body.')
  await page.keyboard.type('@')
  await panel(page).locator('.topos-agent-chat-mode-select').click()
  await expect(panel(page).getByRole('menuitemradio').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel(page).getByRole('menu')).toHaveCount(0)
  await expect(panel(page)).toBeVisible()
  await input(page).click()
  await page.keyboard.type('@')
  await expect(panel(page).getByRole('listbox').last()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel(page).getByRole('listbox')).toHaveCount(0)
  await page.keyboard.press('Backspace')
  const sure = page.locator('.topos-agent-acknowledgement-modal')
  await mode(page, 'agent-yolo')
  await expect(sure).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sure).toHaveCount(0)
  await expect(panel(page)).toBeVisible()
  await mode(page, 'agent-yolo')
  await sure.locator('input[type="checkbox"]').check()
  await sure.locator('.topos-agent-acknowledgement-modal-confirm').click()
  await expect(panel(page)).toBeVisible()
  model.plan(change, { text: 'Done.' })
  await input(page).click()
  await page.keyboard.type('Improve this note')
  await page.keyboard.press('Enter')
  await expect(panel(page)).toContainText('Done.', { timeout: 15_000 })
  await expect.poll(() => app.read('Target.md')).toContain('A better body.')
})

base('says that there is no model, and leads to where one is set up', async ({ app }) => {
  const { page } = app
  await atTheEnd(app, 'Target body.')
  await page.keyboard.type('@')
  await panel(page).getByRole('button', { name: 'Choose a model' }).click()
  await expect(panel(page)).toHaveCount(0)
  await expect(page.locator('.topos-settings-body[data-section="ai/models"]')).toBeVisible()
})

test('a long conversation stays within the window, and can be read back while an answer is written', async ({ app, model }) => {
  const { page } = app
  await atTheEnd(app, 'Target body.')
  const answer = (name: string) => Array.from({ length: 30 }, (_, line) => `${name}, line ${line}.`).join('\n\n')
  model.plan({ text: answer('First') }, { text: answer('Second') }, { text: 'On ', endless: true })
  await ask(page, 'One')
  await expect(panel(page)).toContainText('First, line 29.', { timeout: 15_000 })
  for (const [question, end] of [
    ['Two', 'Second, line 29.'],
    ['Three', 'on and on and'],
  ] as const) {
    await expect(panel(page).locator('.topos-agent-is-stop')).toHaveCount(0)
    await input(page).click()
    await page.keyboard.type(question)
    await page.keyboard.press('Enter')
    await expect(panel(page)).toContainText(end, { timeout: 15_000 })
  }
  expect((await panel(page).boundingBox())!.height).toBeLessThanOrEqual(500)
  const list = panel(page).locator('.topos-agent-chat-messages')
  const left = () => list.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)
  expect(await left()).toBeLessThan(60)

  await list.hover()
  const top = () => list.evaluate((element) => element.scrollTop)
  const before = await top()
  await page.mouse.wheel(0, -400)
  await expect.poll(top).toBeLessThan(before - 300)
  // WebKit on Linux glides to where the wheel takes it
  await list.evaluate(async (element) => {
    for (let last = NaN, still = 0; still < 15; last = element.scrollTop) {
      await new Promise(requestAnimationFrame)
      still = element.scrollTop === last ? still + 1 : 0
    }
  })
  /** Where it is, and where on the screen the first line that shows is. */
  const reading = () =>
    list.evaluate((element) => {
      const edge = element.getBoundingClientRect().top
      const line = [...element.querySelectorAll('p')].find((each) => each.getBoundingClientRect().top >= edge)!
      return { top: element.scrollTop, line: line.textContent, y: line.getBoundingClientRect().top }
    })
  const read = await reading()
  expect(read.line).toContain('Second, line')
  const shown = await list.evaluate((element) => element.scrollHeight)
  await expect.poll(() => list.evaluate((element) => element.scrollHeight)).toBeGreaterThan(shown + 40)
  expect(await reading()).toEqual(read)

  // back at the end it goes along with the answer again
  await expect(async () => {
    await page.mouse.wheel(0, 2000)
    expect(await left()).toBeLessThan(5)
  }).toPass()
  const end = await top()
  await expect.poll(top).toBeGreaterThan(end + 40)
  expect(await left()).toBeLessThan(60)
})
