import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, stagePane, test, type ToposApp } from '../fixtures.ts'
import { startScriptedModel } from '../scripted-model.ts'

const MCP_SERVER = resolve(import.meta.dirname, '../../packages/agent/src/host/testing/mcp-server.mjs')

let model: Awaited<ReturnType<typeof startScriptedModel>>
test.beforeEach(async () => void (model = await startScriptedModel()))
test.afterEach(() => model.stop())

/** Open the chat where no CLI was ever chosen, and set up one model. */
async function openChat(app: ToposApp) {
  const { page } = app
  await page.locator('[data-action="agent.open"]').click()
  await expect(chat(page).input).toBeVisible({ timeout: 15_000 })
  await app.settings('ai/models')
  const dialog = page.locator('dialog.topos-dialog[open]')
  await page.locator('.topos-setting-card-head button').click()
  await dialog.locator('[data-preset="custom"]').click()
  await dialog.locator('input[inputmode="url"]').fill(model.url)
  await dialog.locator('button[type="submit"]').click()
  await expect(dialog).toHaveCount(0)
  await page.locator('.topos-models-provider .topos-models-list').first().locator('button').nth(1).click()
  await dialog.getByRole('combobox').first().click()
  await dialog.getByRole('option', { name: 'scripted' }).click()
  await dialog.locator('button[type="submit"]').click()
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.topos-modal-page')).toHaveCount(0)
  await expect(chat(page).model).toContainText('scripted', { timeout: 15_000 })
}

function chat(page: Page) {
  const view = page.locator('.topos-agent-chat-view')
  return {
    view,
    input: view.locator('.topos-agent-chat-footer [contenteditable="true"]'),
    questions: view.locator('.topos-agent-chat-messages-user .topos-agent-user-message-card-content'),
    answers: view.locator('.topos-agent-assistant-answer-item'),
    stop: view.locator('.topos-agent-chat-user-input-submit-button-circle.topos-agent-is-stop'),
    model: view.locator('.topos-agent-cli-runtime-controls'),
    approval: view.locator('.topos-agent-toolcall-footer button'),
    async say(text: string) {
      await this.input.click()
      await page.keyboard.type(text)
      await page.keyboard.press('Enter')
    },
    async answered(text: string) {
      await expect(this.answers.last()).toContainText(text, { timeout: 15_000 })
      await expect(this.stop).toHaveCount(0)
    },
    async mode(mode: 'ask' | 'agent' | 'agent-yolo') {
      await view.locator('.topos-agent-chat-mode-select').click()
      await page.locator(`[role="menuitemradio"][data-mode="${mode}"]`).click()
    },
  }
}

const change = (path: string, oldText: string, newText: string) => ({
  calls: [{ name: 'edit', input: { path, edits: [{ oldText, newText }] } }],
})

test('talks with the agent that comes with Topos, which asks before it changes a note, and goes on after a restart @smoke', async ({
  app,
}) => {
  await app.write('plan.md', 'Every evening.\n\nThe end.')
  await openChat(app)
  await app.page.locator('.topos-files').getByText('plan', { exact: true }).click()
  const { approval } = chat(app.page)
  model.plan(
    { text: 'I will look.', calls: [{ name: 'read', input: { path: 'plan.md' } }] },
    change('plan.md', 'Every evening.', 'After 1, 3 and 8 days.'),
    { text: 'The plan is better now.' },
  )
  await chat(app.page).say('Improve the plan')
  await expect(approval.first()).toBeVisible({ timeout: 15_000 })
  expect(await app.read('plan.md')).toBe('Every evening.\n\nThe end.')
  await approval.first().click()
  await chat(app.page).answered('The plan is better now.')
  const note = app.page.locator('.topos-markdown-editor')
  await expect(note.locator('.topos-markdown-pending-added')).toHaveText('After 1, 3 and 8 days.')
  await note.locator('.topos-markdown-pending-choice button').nth(1).click()
  await expect.poll(() => app.read('plan.md')).toBe('Every evening.\n\nThe end.')

  // let the workspace write which conversation is open
  await expect.poll(() => app.read(`.topos/workspace/${app.kind}.json`).catch(() => '')).toMatch(/chat\/[\w-]+/)
  await app.page.waitForTimeout(800)
  await app.restart()
  const again = chat(app.page)
  await expect(again.questions).toHaveText(['Improve the plan'], { timeout: 15_000 })
  model.plan({ text: 'You asked for a better plan.' })
  await again.say('What did I ask?')
  await again.answered('You asked for a better plan.')
  // it still knows the whole conversation
  expect(JSON.stringify(model.asked.at(-1)!.messages)).toContain('Improve the plan')
})

test('keeps to the mode it is in', async ({ app }) => {
  await app.write('plan.md', 'one')
  await openChat(app)
  const view = chat(app.page)

  await view.mode('ask')
  model.plan(
    change('plan.md', 'one', 'two'),
    { calls: [{ name: 'bash', input: { command: 'echo no > made.md' } }] },
    { text: 'I may not.' },
  )
  await view.say('Change it')
  await view.answered('I may not.')
  await expect(view.approval).toHaveCount(0)
  expect(await app.read('plan.md')).toBe('one')
  await expect(app.read('made.md')).rejects.toThrow()
  const offered = model.asked.at(-1)!.tools!.map(({ function: { name } }) => name)
  expect(offered).toContain('read')
  for (const name of ['edit', 'write', 'bash', 'edit_board']) expect(offered).not.toContain(name)

  await view.mode('agent')
  model.plan(change('plan.md', 'one', 'two'), { text: 'As you wish.' })
  await view.say('Change it')
  await expect(view.approval.first()).toBeVisible({ timeout: 15_000 })
  await view.approval.last().click()
  await view.answered('As you wish.')
  expect(await app.read('plan.md')).toBe('one')

  await view.mode('agent-yolo')
  const sure = app.page.locator('.topos-agent-acknowledgement-modal')
  await sure.locator('input[type="checkbox"]').check()
  await sure.locator('.topos-agent-acknowledgement-modal-confirm').click()
  model.plan(change('plan.md', 'one', 'two'), { text: 'Changed.' })
  await view.say('Change it')
  await view.answered('Changed.')
  expect(await app.read('plan.md')).toBe('two')
})

test('changes a board with the tool for boards, never as text', async ({ app }) => {
  const nodes = [{ id: 'c-1', type: 'text', x: 0, y: 0, w: 260, h: 156, text: 'Spacing' }]
  await app.write('b.yoloboard', JSON.stringify({ version: 1, camera: { x: 0, y: 0, scale: 1 }, nodes, edges: [] }))
  await openChat(app)
  await app.page.locator('.topos-files').getByText('b', { exact: true }).click()
  const view = chat(app.page)
  model.plan(
    change('b.yoloboard', 'Spacing', 'Broken"'),
    { calls: [{ name: 'edit_board', input: { path: 'b.yoloboard', update: [{ id: 'c-1', text: 'Days' }] } }] },
    { text: 'The card says it now.' },
  )
  await view.say('Change the card')
  await expect(view.approval.first()).toBeVisible({ timeout: 15_000 })
  await view.approval.first().click()
  await view.answered('The card says it now.')
  expect(JSON.stringify(model.asked[1]!.messages)).toContain('edit_board')
  await expect(app.page.locator('.topos-whiteboard-pending')).toBeVisible()
  const board = JSON.parse(await app.read('b.yoloboard')) as { nodes: { text: string }[] }
  expect(board.nodes.map(({ text }) => text)).toEqual(['Days'])
})

test('stops, and answers a message again once it was changed', async ({ app }) => {
  await openChat(app)
  const view = chat(app.page)
  model.plan({ text: 'This goes ', endless: true })
  await view.say('Tell me evrything')
  await expect(view.answers.last()).toContainText('on and on', { timeout: 15_000 })
  await view.stop.click()
  await expect(view.stop).toHaveCount(0)

  model.plan({ text: 'Everything, then.' })
  await view.questions.first().click()
  const editor = view.view.locator('.topos-agent-chat-messages-user [contenteditable="true"]')
  await editor.press('ControlOrMeta+a')
  await app.page.keyboard.type('Tell me everything')
  await app.page.keyboard.press('Enter')
  await view.answered('Everything, then.')
  await expect(view.questions).toHaveText(['Tell me everything'])
  expect(JSON.stringify(model.asked.at(-1)!.messages)).not.toContain('evrything')
})

test('says how to go on when there is no model', async ({ app }) => {
  await app.page.locator('[data-action="agent.open"]').click()
  const view = chat(app.page)
  await expect(view.input).toBeVisible({ timeout: 15_000 })
  await view.say('Hello')
  const card = view.view.locator('.topos-agent-assistant-error-card')
  await expect(card).toBeVisible({ timeout: 15_000 })
  await card.locator('button').click()
  await expect(app.page.locator('.topos-settings-tabs [data-value="ai/models"]')).toHaveAttribute('aria-checked', 'true')
})

test('has assistants of its own making, each with its prompt and tools', async ({ app }) => {
  const { page } = app
  const assistants = [
    { id: 'default', name: 'Topos', systemPrompt: '' },
    { id: 'rev', name: 'Reviewer', systemPrompt: 'Find the weak claims.', disabledTools: ['bash'] },
  ]
  await app.write('.topos/config/assistants.json', JSON.stringify({ assistants }))
  await app.write('Topos/skills/claims/SKILL.md', '---\ndescription: How to weigh a claim.\n---\nAsk for the source.')
  await app.write('Topos/memory/global/MEMORY.md', 'Prefers short answers.')
  await openChat(app)
  await page.locator('.topos-agent-chat-view').getByRole('button', { name: 'Topos', exact: true }).first().click()
  await page.locator('.topos-agent-agent-picker').getByText('Reviewer').click()
  const view = chat(page)
  model.plan({ text: 'Claim 2 is weak.' })
  await view.say('Look at this')
  await view.answered('Claim 2 is weak.')
  const { messages, tools } = model.asked[0]!
  const system = JSON.stringify(messages[0])
  for (const part of ['Find the weak claims.', 'How to weigh a claim.', 'Prefers short answers.']) expect(system).toContain(part)
  expect(tools!.map(({ function: { name } }) => name)).not.toContain('bash')
})

test('sets up assistants, MCP servers, web search and skills, and keeps secrets off the page', async ({ app }) => {
  const { page } = app
  await app.write('Topos/skills/claims/SKILL.md', '---\ndescription: How to weigh a claim.\n---\nAsk for the source.')
  const received: (string | Buffer)[] = []
  page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => void received.push(payload)))
  await page.reload()
  // from the chat the settings open in a dialog, and everything here lies over that one
  await page.locator('[data-action="agent.open"]').click()
  await page.locator('.topos-agent-chat-view').getByRole('button', { name: 'Topos', exact: true }).first().click()
  await page.locator('.topos-agent-assistant-selector-footer-btn').click()
  const agents = page.locator('.topos-agents')
  await expect(agents).toBeVisible()
  const dialog = page.locator('dialog.topos-dialog[open]')
  const confirm = dialog.last().locator('.topos-dialog-actions .topos-button').last()

  // an assistant that does without commands and has the skill in every request
  await agents.getByRole('button', { name: 'New assistant' }).first().click()
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Reviewer')
  await dialog.getByRole('textbox', { name: 'System prompt' }).fill('Find the weak claims.')
  await dialog.getByRole('button', { name: 'Choose icon' }).click()
  await dialog.last().getByRole('button', { name: 'graduation-cap' }).click()
  await expect(dialog).toHaveCount(1)
  await dialog.locator('[data-value="tools"]').click()
  await dialog.getByRole('switch', { name: 'Run commands' }).click()
  await dialog.locator('[data-value="skills"]').click()
  await dialog.getByRole('combobox').selectOption('always')
  await confirm.click()
  await expect(dialog).toHaveCount(0)
  await expect(agents.locator('.topos-agents-card')).toHaveCount(2)
  const kept = async () => JSON.parse(await app.read('.topos/config/assistants.json')) as { assistants: unknown[] }
  await expect
    .poll(async () => (await kept()).assistants[1])
    .toMatchObject({
      name: 'Reviewer',
      systemPrompt: 'Find the weak claims.',
      disabledTools: ['bash'],
      skills: { claims: { loadMode: 'always' } },
    })

  // the menu of an assistant
  await agents.getByRole('button', { name: 'More for Reviewer' }).click()
  await page.locator('.topos-menu [data-id="duplicate"]').click()
  await expect(agents.locator('.topos-agents-card')).toHaveCount(3)

  // an MCP server, from the JSON its documentation gives
  await agents.getByRole('button', { name: 'Manage tools' }).click()
  await dialog.getByRole('button', { name: 'Add server' }).click()
  await dialog.last().locator('[data-value="json"]').click()
  const server = { command: process.execPath, args: [MCP_SERVER], env: { GREETING: 'a-secret-greeting' } }
  await dialog
    .last()
    .locator('textarea')
    .fill(JSON.stringify({ mcpServers: { tester: server } }))
  await confirm.click()
  await expect(dialog).toHaveCount(1)
  await expect(dialog.locator('.topos-list-row', { hasText: 'tester' })).toContainText('2 of 2', { timeout: 15_000 })

  await dialog.getByRole('button', { name: 'Web search settings' }).click()
  await dialog.last().getByRole('button', { name: 'Add', exact: true }).click()
  await page.locator('.topos-menu [data-id="tavily"]').click()
  await expect(dialog).toHaveCount(3)
  await dialog.last().getByRole('textbox', { name: 'API key' }).fill('a-secret-key')
  await confirm.click()
  await expect(dialog).toHaveCount(2)
  await expect(dialog.last().getByRole('radio', { name: 'Use Tavily' })).toBeChecked()

  // Escape leaves one dialog at a time
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(agents).toBeVisible()

  await agents.getByRole('button', { name: 'Manage skills' }).click()
  await dialog.getByRole('button', { name: 'New skill' }).click()
  await expect(dialog).toHaveCount(2)
  await page.keyboard.type('Sources')
  await page.keyboard.press('Enter')
  await expect.poll(() => app.read('Topos/skills/Sources/SKILL.md').catch(() => '')).toContain('Sources')

  const local = await readFile(join(app.data, 'agent.json'), 'utf8')
  for (const secret of ['a-secret-greeting', 'a-secret-key']) {
    expect(local).toContain(secret)
    expect(received.filter((payload) => payload.includes(secret))).toEqual([])
  }
})

test('the list of models stays inside the window, also while it is searched', async ({ app }) => {
  const { page } = app
  await openChat(app)
  await chat(page).model.click()
  const list = page.locator('.topos-agent-model-select-popover')
  // where it is drawn to stay: it comes in from 4 px below, and a shorter list is placed after it is laid out
  const sides = () =>
    list.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map(({ finished }) => finished))
      await new Promise((painted) => requestAnimationFrame(() => setTimeout(painted)))
      const { left, right, bottom } = element.getBoundingClientRect()
      return { left: left >= 0, right: right <= innerWidth, bottom: Math.round(bottom) }
    })
  await expect(list).toBeVisible()
  await expect.poll(sides).toMatchObject({ left: true, right: true })
  const { bottom } = await sides()
  await page.keyboard.type('nothing like it')
  await expect(list.getByRole('menuitemradio')).toHaveCount(0)
  expect(await sides()).toEqual({ left: true, right: true, bottom })
})

test('the size of the chat goes on changing while an arrow key is pressed again and again', async ({ app }) => {
  const { page } = app
  await page.evaluate(() => void window.topos!.root.workspace.open('topos:settings/ai/others'))
  const slider = page.getByRole('slider')
  await slider.focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await expect(slider).toHaveValue('1.2')
  await expect(slider).toBeFocused()
  await expect.poll(() => app.read('.topos/config/agent.json').catch(() => '')).toContain('1.2')
})

for (const mode of ['inline', 'badge'] as const) {
  test(`takes a passage another plugin hands over, shown ${mode === 'inline' ? 'in the text' : 'above it'}`, async ({ app }) => {
    const { page } = app
    await app.write('plan.md', 'A passage to quote.\n\nMore.')
    await openChat(app)
    await page.evaluate((mentionDisplayMode) => window.topos!.root.config.update('agent', { chatOptions: { mentionDisplayMode } }), mode)
    await app.open('plan.md')
    const view = chat(page)
    const box = view.view.locator('.topos-agent-chat-footer')
    const question = view.view.locator('.topos-agent-chat-messages-user')
    const compose = (draft: object) =>
      page.evaluate(
        (draft) =>
          window.topos!.root.agent.compose({
            selection: { path: 'plan.md', content: 'A passage to quote.', startLine: 1, endLine: 1 },
            ...draft,
          }),
        draft,
      )
    const line = page.locator('.topos-markdown-editor .cm-line', { hasText: 'A passage to quote.' })
    // the input box follows what is selected, and this is the very same passage
    await line.click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await expect(box).toContainText('plan.md')

    await view.input.click()
    await page.keyboard.type('My words')
    await compose({})
    await line.click()
    await page.waitForTimeout(400)
    await expect(box).toContainText('plan.md')
    model.plan({ text: 'It is fine.' })
    await view.input.click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type(' and more')
    await page.keyboard.press('Enter')
    await view.answered('It is fine.')
    expect(JSON.stringify(model.asked.at(-1)!.messages)).toContain('A passage to quote.')
    await expect(question.last()).toContainText('My words')
    await expect(question.last().getByText(/plan\.md/)).toHaveCount(1)
    await expect(box).not.toContainText('plan.md')

    await view.input.click()
    await page.keyboard.type('Half a thought')
    model.plan({ text: 'Still fine.' })
    await compose({ text: 'Why?', send: true })
    await view.answered('Still fine.')
    await expect(question.last()).toContainText('Why?')
    await expect(question.last().getByText(/plan\.md/)).toHaveCount(1)
    await expect(view.input).toContainText('Half a thought')
  })
}

test('works in a window of another plugin, asks there before it changes a note, and goes on in the chat', async ({ app }) => {
  const { page } = app
  await app.write('plan.md', 'one')
  await openChat(app)
  const view = chat(page)
  await view.mode('ask')
  const held = await page.evaluateHandle(() => window.topos!.root.agent.embed())
  const running = () => held.evaluate((conversation) => conversation.state.getSnapshot().running)
  const send = (message: object) => held.evaluate((conversation, message) => conversation.send(message), message)

  model.nameThem('A better plan')
  model.plan(change('plan.md', 'one', 'two'), { text: 'Changed.' })
  await send({ text: 'Change it', mode: 'agent', context: 'The caret is after "one".' })
  await expect.poll(() => model.asked.length).toBe(1)
  expect(JSON.stringify(model.asked[0]!.messages)).toContain('The caret is after')
  expect(await running()).toBe(true)
  const refused = await send({ text: 'And more', mode: 'agent' }).catch((error: Error) => error.message)
  expect(refused).toContain('Wait for the current answer')
  expect(await app.read('plan.md')).toBe('one')

  // the chat takes over what is under way, and its owner may go
  await held.evaluate((conversation) => {
    conversation.openInChat()
    conversation.dispose()
  })
  await expect(view.questions).toHaveText(['Change it'])
  await expect(page.locator('.topos-agent-chat-topbar-title')).toHaveText('A better plan')
  await expect(view.approval.first()).toBeVisible({ timeout: 15_000 })
  await view.approval.first().click()
  await view.answered('Changed.')
  expect(await app.read('plan.md')).toBe('two')

  // one that was not taken over stops with its owner; the mode of the chat's next conversations is as it was
  const other = await page.evaluateHandle(() => window.topos!.root.agent.embed())
  model.plan({ text: 'On', endless: true })
  await other.evaluate((conversation) => conversation.send({ text: 'Go on for ever', mode: 'ask' }))
  await expect(page.locator('.topos-agent-chat-view')).toBeVisible()
  await other.evaluate((conversation) => conversation.dispose())
  await expect.poll(() => page.evaluate(() => window.topos!.root.agent.connection.runs.getSnapshot().length)).toBe(0)
})

test('names a conversation with a model, tells when it is done, exports it and draws the chat larger', async ({ app }) => {
  await openChat(app)
  const { page } = app
  const view = chat(page)
  // stands for the system's notifications, which a test cannot see
  await page.evaluate(async () => {
    const heard: { title: string; onclick?: () => void }[] = []
    Object.assign(window, {
      heard,
      Notification: class {
        static permission = 'granted'
        onclick?: () => void
        constructor(readonly title: string) {
          heard.push(this)
        }
        close() {}
      },
    })
    const { root } = (window as unknown as { topos: { root: { config: { update(n: string, v: object): Promise<void> } } } }).topos
    await root.config.update('agent', {
      notificationOptions: { enabled: true, channel: 'both', timing: 'always' },
      chatOptions: { chatFontScale: 1.2 },
    })
  })
  model.nameThem('"Apple orchard care"')
  model.plan({ text: 'Prune in winter.' })
  await view.say('How do I look after the apple trees behind the house?')
  await view.answered('Prune in winter.')
  await expect(page.locator('.topos-agent-chat-topbar-title')).toHaveText('Apple orchard care', { timeout: 15_000 })
  expect(model.titling).toHaveLength(1)
  await expect(view.view.locator('.topos-agent-chat-container')).toHaveCSS('zoom', '1.2')

  const heard = () => page.evaluate(() => (window as unknown as { heard: { title: string }[] }).heard.map(({ title }) => title))
  await expect.poll(heard).toHaveLength(1)

  await page.locator('.topos-agent-chat-topbar-icon[aria-label="More"]').click()
  await page.getByRole('menuitem', { name: /Export|导出/ }).click()
  const exported = `Exports/Apple orchard care - ${new Date().toLocaleDateString('sv')}.md`
  await page
    .locator('.topos-notice')
    .getByRole('button', { name: /^(Open|打开)$/ })
    .click()
  await expect(stagePane(page, exported)).toBeVisible()
  await expect.poll(() => app.read(exported).catch(() => '')).toContain('## Assistant\n\nPrune in winter.')
  expect(await app.read(exported)).toContain('## User\n\nHow do I look after the apple trees')
})
