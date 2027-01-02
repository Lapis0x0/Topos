import type { Page } from '@playwright/test'
import { expect, stagePane, test as base, type ToposApp } from '../fixtures.ts'
import { test } from '../models.ts'

interface Card {
  id: string
  type: string
  x: number
  y: number
  w: number
  h: number
  text: string
}

const card = (id: string, x: number, text: string): Card => ({ id, type: 'text', x, y: 100, w: 260, h: 160, text })
const ARROW = { id: 'e', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left' }
const board = (nodes: Card[]) => JSON.stringify({ version: 1, camera: { x: 0, y: 0, scale: 1 }, nodes, edges: [ARROW] })

const saved = async (app: ToposApp) => (JSON.parse(await app.read('Board.yoloboard')) as { nodes: Card[] }).nodes
const savedText = async (app: ToposApp, id = 'b') => (await saved(app)).find((node) => node.id === id)?.text

const instruction = (page: Page, name: string) => stagePane(page).locator('.topos-whiteboard-card-chip', { hasText: name })
const incoming = (page: Page) => stagePane(page).locator('.topos-whiteboard-card-stream-text')

/** A board with a card pointing at an empty one, which is selected. */
async function openBoard(app: ToposApp) {
  await app.write('Board.yoloboard', board([card('a', 40, 'Ants build bridges.'), card('b', 400, '')]))
  await app.page.locator('.topos-files .topos-row[data-path="Board.yoloboard"]').waitFor()
  await app.open('Board.yoloboard')
  const viewport = stagePane(app.page).locator('.topos-whiteboard-viewport')
  await viewport.waitFor()
  await viewport.click({ position: { x: 530, y: 230 } })
  return viewport
}

test('an empty card is written from the cards that point at it, as one step to undo', async ({ app, models }) => {
  const { page } = app
  await openBoard(app)
  await expect(stagePane(page).locator('.topos-whiteboard-card-chip')).toHaveText(['Expand', 'Ideas', 'Challenge', 'Summarize'])
  await instruction(page, 'Challenge').click()
  await expect.poll(() => savedText(app)).toBe('Hello there')
  const asked = JSON.stringify(models.requests.at(-1)!.body)
  expect(asked).toContain('Ants build bridges.')
  expect(asked).toContain('Challenge the source card(s)')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => savedText(app)).toBe('')
})

test('stopping keeps what has arrived and cuts the connection', async ({ app, models }) => {
  const { page } = app
  await models.use('fake-endless')
  await openBoard(app)
  await instruction(page, 'Expand').click()
  await expect(incoming(page)).toContainText('5')
  await stagePane(page).getByRole('button', { name: 'Stop' }).click()
  await expect.poll(() => savedText(app)).toMatch(/^0 1 2 3 4 5/)
  await expect.poll(() => models.requests.at(-1)!.cut).toBe(true)
})

test('a double click while a card is written opens it on what has arrived', async ({ app, models }) => {
  const { page } = app
  await models.use('fake-endless')
  const viewport = await openBoard(app)
  await instruction(page, 'Expand').click()
  await expect(incoming(page)).toContainText('5')
  await viewport.dblclick({ position: { x: 530, y: 230 } })
  const editor = stagePane(page).locator('.topos-whiteboard-editor .cm-content')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('and mine')
  await page.keyboard.press('Escape')
  await expect.poll(() => savedText(app)).toMatch(/^0 1 2 3 4 5.*and mine$/)
  expect(models.requests.at(-1)!.cut).toBe(true)
})

test('another program changes the board while a card is written', async ({ app, models }) => {
  const { page } = app
  await models.use('fake-endless')
  const viewport = await openBoard(app)
  await instruction(page, 'Expand').click()
  await expect(incoming(page)).toContainText('5')

  // elsewhere on the board: the card goes on being written
  const moved = { ...card('b', 400, ''), h: 200 }
  await app.write('Board.yoloboard', board([card('a', 40, 'Ants build rafts.'), moved]))
  await expect(viewport.locator('.topos-whiteboard-card', { hasText: 'Ants build rafts.' })).toBeVisible()
  const before = (await incoming(page).innerText()).length
  await expect.poll(async () => (await incoming(page).innerText()).length).toBeGreaterThan(before)

  // in the card itself: what was written there stays
  await app.write('Board.yoloboard', board([card('a', 40, 'Ants build rafts.'), { ...moved, text: 'Written by hand' }]))
  await expect(incoming(page)).toHaveCount(0)
  await expect.poll(() => models.requests.at(-1)!.cut).toBe(true)
  // longer than the board waits to write: whatever it has to say is in the file by then
  await page.waitForTimeout(1500)
  expect(await savedText(app)).toBe('Written by hand')
})

test('a card deleted while it is written comes back with what had arrived', async ({ app, models }) => {
  const { page } = app
  await models.use('fake-endless')
  await openBoard(app)
  await instruction(page, 'Expand').click()
  await expect(incoming(page)).toContainText('5')
  await page.keyboard.press('Delete')
  await expect.poll(async () => (await saved(app)).map(({ id }) => id)).toEqual(['a'])
  await expect.poll(() => models.requests.at(-1)!.cut).toBe(true)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => savedText(app)).toMatch(/^0 1 2 3 4 5/)
})

test('a board closed while a card is written keeps what had arrived', async ({ app, models }) => {
  const { page } = app
  await models.use('fake-endless')
  await openBoard(app)
  await instruction(page, 'Expand').click()
  await expect(incoming(page)).toContainText('5')
  await page.locator('.topos-tabbar[data-area="stage"] .topos-tab').first().click({ button: 'middle' })
  await expect.poll(() => savedText(app)).toMatch(/^0 1 2 3 4 5/)
  await expect.poll(() => models.requests.at(-1)!.cut).toBe(true)
})

base('without a model an empty card says where to choose one', async ({ app }) => {
  const { page } = app
  await openBoard(app)
  await instruction(page, 'Summarize').click()
  await page.locator('.topos-notice').getByRole('button', { name: 'Choose a model' }).click()
  await expect(page.locator('.topos-settings-body[data-section="ai/models"]')).toBeVisible()
  expect(await savedText(app)).toBe('')
})
