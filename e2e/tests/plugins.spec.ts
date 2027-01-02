import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, stagePane, test as plain, type ToposApp } from '../fixtures.ts'
import { test } from '../models.ts'

/** YOLO and the whiteboard, each switched off as a whole, with the other one or without. */

const CODEX = resolve(import.meta.dirname, '../cli/codex.mjs')
const BOARD = 'Board.yoloboard'
const card = (id: string, x: number, text: string) => ({ id, type: 'text', x, y: 100, w: 260, h: 160, text })
const board = JSON.stringify({
  version: 1,
  camera: { x: 0, y: 0, scale: 1 },
  nodes: [card('a', 40, 'Ants build bridges.'), card('b', 400, '')],
  edges: [],
})

const ribbon = (page: Page, action: string) => page.locator(`.topos-ribbon [data-action="${action}"]`)
const chips = (page: Page) => stagePane(page).locator('.topos-whiteboard-card-chip')
const placeholder = (page: Page) => page.locator('.topos-placeholder')
const chatInput = (page: Page) => page.locator('.topos-agent-chat-view .topos-agent-chat-footer [contenteditable="true"]')

/** Every problem the page reports, in the order they come. */
function problems(page: Page): string[] {
  const found: string[] = []
  // WebKit has no `requestIdleCallback`, which the typesetting of boards reports whether or not anything is switched
  const note = (text: string) => void (/requestIdleCallback/.test(text) || found.push(text))
  page.on('pageerror', (error) => note(error.message))
  page.on('console', (message) => message.type() === 'error' && note(message.text()))
  return found
}

async function flip(app: ToposApp, changes: Record<string, boolean>) {
  const settings = await app.settings('plugins')
  for (const [id, on] of Object.entries(changes)) {
    const button = settings.locator(`button[data-plugin="${id}"]`)
    if ((await button.getAttribute('aria-checked')) !== String(on)) await button.click()
    await expect(button).toHaveAttribute('aria-checked', String(on))
  }
  await app.closeSettings()
}

/** What the client has registered, by who offers it. */
const offered = (page: Page) =>
  page.evaluate(() => {
    const { actions, settings, views } = window.topos!.root
    return {
      actions: actions.list.getSnapshot().map(({ id }) => id),
      settings: settings.sections.getSnapshot().map(({ id }) => id),
      views: views.definitions.getSnapshot().map(({ id }) => id),
    }
  })
const ofYolo = (id: string) => /^(ai|agent|models|knowledge|writing)\b/.test(id)
const ofBoards = (id: string) => id.startsWith('whiteboard')

async function openBoard(app: ToposApp) {
  await app.write(BOARD, board)
  await app.open(BOARD)
}

/** Select the empty card of the board. */
async function selectEmpty(page: Page) {
  const viewport = stagePane(page).locator('.topos-whiteboard-viewport')
  await viewport.waitFor()
  await viewport.click({ position: { x: 530, y: 230 } })
}

/** The names of the tools an agent of Topos has. */
const agentTools = (page: Page) =>
  page.evaluate(async () => (await window.topos!.root.remote.service('agent').tools()).map(({ name }) => name))

test('both on: a board writes with the model, and agents work on boards', async ({ app, models: _ }) => {
  const { page } = app
  await openBoard(app)
  await selectEmpty(page)
  await expect(chips(page).first()).toBeVisible()
  await expect(ribbon(page, 'agent.open')).toBeVisible()
  expect(await agentTools(page)).toEqual(expect.arrayContaining(['read_board', 'edit_board']))
  const settings = await app.settings('ai/models')
  await expect(settings.locator('.topos-settings-group')).toHaveText(['Options', 'Plugins'])
  await expect(settings.locator('.topos-settings-nav [data-section]')).toHaveText([
    'General',
    'Appearance',
    'Hotkeys',
    'Plugins',
    'YOLO',
    'Whiteboard',
  ])
})

test('only the whiteboard: boards open without a word of AI, and the rest of YOLO is gone', async ({ app, models }) => {
  const { page } = app
  const found = problems(page)
  await openBoard(app)
  await selectEmpty(page)
  await expect(chips(page).first()).toBeVisible()
  await ribbon(page, 'agent.open').click()
  await expect(chatInput(page)).toBeVisible({ timeout: 15_000 })
  await chatInput(page).click()
  await page.keyboard.type('half a thought')

  await flip(app, { yolo: false })
  await expect(ribbon(page, 'agent.open')).toHaveCount(0)
  await expect(chips(page)).toHaveCount(0)
  await expect(placeholder(page)).toContainText('YOLO is switched off')
  const now = await offered(page)
  expect(Object.values(now).flat().filter(ofYolo)).toEqual([])
  expect(now.actions.filter(ofBoards).length).toBeGreaterThan(0)
  const settings = await app.settings()
  await expect(settings.locator('.topos-settings-nav [data-section="whiteboard"]')).toBeVisible()
  await expect(settings.locator('.topos-settings-nav [data-section="ai"]')).toHaveCount(0)
  await app.closeSettings()
  // nobody asks a model any more
  const asked = models.requests.length
  await page.keyboard.press('ControlOrMeta+Shift+l')
  expect(models.requests.length).toBe(asked)

  // off over a restart, and back as it was
  await app.restart()
  await expect(placeholder(app.page)).toBeVisible()
  await placeholder(app.page).getByRole('button', { name: 'Enable YOLO' }).click()
  await expect(chatInput(app.page)).toContainText('half a thought', { timeout: 15_000 })
  await expect(ribbon(app.page, 'agent.open')).toBeVisible()
  expect(found).toEqual([])
})

test('only YOLO: a board keeps its tab and its file, and agents have no tools for boards', async ({ app, models: _ }) => {
  const { page } = app
  const found = problems(page)
  await openBoard(app)
  await selectEmpty(page)
  // typed and not saved yet as it is switched off
  await page.keyboard.press('Enter')
  const editor = stagePane(page).locator('.topos-whiteboard-editor .cm-content')
  await expect(editor).toBeFocused()
  await page.keyboard.type('the last words')
  await page.evaluate(() => void window.topos!.disable('whiteboard'))
  await expect(placeholder(page)).toContainText('Whiteboard is switched off')
  await expect.poll(() => app.read(BOARD)).toContain('the last words')
  const now = await offered(page)
  expect(Object.values(now).flat().filter(ofBoards)).toEqual([])
  expect(Object.values(now).flat().filter(ofYolo).length).toBeGreaterThan(5)
  await expect.poll(async () => (await agentTools(page)).filter((name) => name.includes('board'))).toEqual([])
  await expect(page.locator(`.topos-files .topos-row[data-path="${BOARD}"]`)).toBeVisible()

  await placeholder(page).getByRole('button', { name: 'Enable Whiteboard' }).click()
  await expect(stagePane(page, BOARD).locator('.topos-whiteboard-card', { hasText: 'the last words' })).toBeVisible()
  await expect.poll(async () => (await agentTools(page)).includes('read_board')).toBe(true)
  expect(found).toEqual([])
})

plain('neither: notes as ever, and boards still follow the notes they show', async ({ app }) => {
  await app.write('.topos/config/plugins.json', JSON.stringify({ enabled: { yolo: false, whiteboard: false } }))
  await app.write(
    BOARD,
    JSON.stringify({ ...JSON.parse(board), nodes: [{ id: 'n', type: 'file', x: 0, y: 0, w: 300, h: 200, file: 'Target.md' }] }),
  )
  await app.restart()
  const { page } = app
  const found = problems(page)
  await app.open('Welcome.md')
  await expect(stagePane(page).locator('.cm-content')).toContainText('See')
  const now = Object.values(await offered(page)).flat()
  expect(now.filter((id) => ofYolo(id) || ofBoards(id))).toEqual([])
  // their code stays where it is
  const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map(({ name }) => name))
  expect(loaded.filter((name) => /\/(yolo|whiteboard)-/.test(name))).toEqual([])
  await page.evaluate(() => window.topos!.root.vaultOps.rename('Target.md', 'Aim.md'))
  await expect.poll(() => app.read(BOARD)).toContain('"Aim.md"')
  await app.open(BOARD)
  await expect(placeholder(page)).toContainText('Whiteboard is switched off')
  expect(found).toEqual([])
})

/** The processes the host in this one started for the CLI, and not those of other tests. */
const processes = () =>
  execFileSync('ps', ['-axo', 'ppid=,pid=,command='], { encoding: 'utf8' })
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(([parent, , ...command]) => Number(parent) === process.pid && command.join(' ').includes(CODEX))
    .map(([, pid]) => pid)

plain('asks before it cuts a conversation short, and ends its process', async ({ app }) => {
  test.setTimeout(90_000)
  const { page } = app
  await app.write('.topos/cache/agent/cli-paths.json', JSON.stringify({ codex: CODEX }))
  await app.write('.topos/config/agent.json', JSON.stringify({ chatOptions: { lastAgent: 'cli:codex' } }))
  await ribbon(page, 'agent.open').click()
  await expect(chatInput(page)).toBeVisible({ timeout: 15_000 })
  await chatInput(page).click()
  await page.keyboard.type('慢慢来')
  await page.keyboard.press('Enter')
  await expect(page.locator('.topos-agent-chat-user-input-submit-button-circle.topos-agent-is-stop')).toBeVisible()
  // the button is there before the process is
  await expect.poll(() => processes().length, { timeout: 15_000 }).toBeGreaterThan(0)

  const settings = await app.settings('plugins')
  const button = settings.locator('button[data-plugin="yolo"]')
  const dialog = settings.locator('dialog[open]').last()
  await button.click()
  await expect(dialog).toContainText('Disable YOLO?')
  await expect(dialog).toContainText('1 conversation(s) still at work')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(button).toHaveAttribute('aria-checked', 'true')
  await button.click()
  await dialog.getByRole('button', { name: 'Disable' }).click()
  await expect(button).toHaveAttribute('aria-checked', 'false')
  await expect.poll(processes).toEqual([])
})

plain('leaves no process behind when it is switched off while one is being started', async ({ app }) => {
  test.setTimeout(90_000)
  const { page } = app
  await app.write('.topos/cache/agent/cli-paths.json', JSON.stringify({ codex: CODEX }))
  await app.write('.topos/config/agent.json', JSON.stringify({ chatOptions: { lastAgent: 'cli:codex' } }))
  // each time a little later in its start
  for (const later of [0, 5, 15, 40, 100, 250]) {
    await page.evaluate(async (later) => {
      const { root, enable, disable } = window.topos!
      await enable('yolo')
      void root.remote
        .service('agent')
        .warmRuntime('codex')
        .catch(() => {})
      await new Promise((done) => setTimeout(done, later))
      await disable('yolo')
    }, later)
  }
  // longer than one takes to start
  await page.waitForTimeout(1500)
  await expect.poll(processes).toEqual([])
})

test('ten times off and on leave nothing twice and nothing behind', async ({ app, models: _, browserName }) => {
  test.setTimeout(90_000)
  const { page } = app
  const found = problems(page)
  await openBoard(app)
  await ribbon(page, 'agent.open').click()
  await expect(chatInput(page)).toBeVisible({ timeout: 15_000 })
  const session = browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined
  await session?.send('Performance.enable')
  /** Listeners and nodes of the page once it has come to rest: what nobody holds any more is not counted. */
  const held = async () => {
    await session?.send('HeapProfiler.collectGarbage')
    const metrics = (await session?.send('Performance.getMetrics'))?.metrics ?? []
    return ['JSEventListeners', 'Nodes'].map((wanted) => metrics.find(({ name }) => name === wanted)?.value).join()
  }
  const take = async () => {
    await expect(chatInput(page)).toBeVisible({ timeout: 15_000 })
    await expect(stagePane(page, BOARD).locator('.topos-whiteboard-viewport')).toBeVisible()
    let last = ''
    await expect.poll(async () => last === (last = await held()), { intervals: [500], timeout: 15_000 }).toBe(true)
    const registered = await page.evaluate(() => {
      const { root } = window.topos!
      const hooks = (root.events as { _hooks: Record<string, unknown[]> })._hooks
      const events = Object.fromEntries(Object.entries(hooks).map(([name, { length }]) => [name, length]))
      return {
        events,
        actions: root.actions.list
          .getSnapshot()
          .map(({ id }) => id)
          .sort(),
        views: root.views.definitions
          .getSnapshot()
          .map(({ id }) => id)
          .sort(),
        settings: root.settings.sections
          .getSnapshot()
          .map(({ id }) => id)
          .sort(),
        sheets: document.querySelectorAll('link[rel="stylesheet"], style').length,
      }
    })
    const [listeners = 0, nodes = 0] = last.split(',').map(Number)
    return { registered, listeners, nodes }
  }
  const round = (on: boolean) =>
    page.evaluate((on) => {
      const { enable, disable } = window.topos!
      const set = on ? enable : disable
      return Promise.all([set('yolo'), set('whiteboard')])
    }, on)
  // the first round brings in what stays once it was there, such as style sheets
  await round(false)
  await round(true)
  const before = await take()
  for (let i = 0; i < 10; i++) {
    await round(false)
    await expect(placeholder(page)).toHaveCount(2)
    await round(true)
  }
  const after = await take()
  expect(after.registered).toEqual(before.registered)
  // the page is never drawn quite alike; one of them left by every round would be ten
  expect(after.listeners).toBeLessThan(before.listeners + 10)
  expect(after.nodes).toBeLessThan(before.nodes + 100)
  expect(found).toEqual([])
})
