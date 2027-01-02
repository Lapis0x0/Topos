import { resolve } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, stagePane, test, type ToposApp } from '../fixtures.ts'

/**
 * What opens over the page: it is in front, a press reaches it, it is inside
 * the window and it stays with what opened it.
 */

const CODEX = resolve(import.meta.dirname, '../cli/codex.mjs')

const menu = (page: Page) => page.locator('.topos-menu:not([data-exiting])')
const tooltip = (page: Page) => page.locator('.topos-tooltip:not([data-exiting])')
const dialogs = (page: Page) => page.locator('dialog[open]:not([data-exiting])')

/** `layer` is what the browser finds at its middle and near its corners, and all of it is inside the window. */
async function expectInFront(layer: Locator) {
  await expect
    .poll(() =>
      layer.evaluate((element: HTMLElement) => {
        const box = element.getBoundingClientRect()
        const inside = box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight
        // a tooltip lets the pointer through, but not what covers it
        const before = element.style.pointerEvents
        element.style.pointerEvents = 'auto'
        const points = [0.5, 0.5, 0.1, 0.2, 0.9, 0.8]
        const found: boolean[] = []
        for (let i = 0; i < points.length; i += 2) {
          const at = document.elementFromPoint(box.left + box.width * points[i]!, box.top + box.height * points[i + 1]!)
          found.push(element.contains(at))
        }
        element.style.pointerEvents = before
        return { inside, found }
      }),
    )
    .toEqual({ inside: true, found: [true, true, true] })
}

/** Open the chat with its sidebar, and there the dialog for a new project. */
async function openProjectDialog({ page, write }: ToposApp) {
  await page.setViewportSize({ width: 1400, height: 800 })
  await write('.topos/cache/agent/cli-paths.json', JSON.stringify({ codex: CODEX }))
  await write('.topos/config/agent.json', JSON.stringify({ chatOptions: { lastAgent: 'cli:codex' } }))
  await page.locator('[data-action="agent.open"]').click()
  const chat = page.locator('.topos-agent-chat-view')
  await expect(chat.locator('.topos-agent-chat-footer [contenteditable="true"]')).toBeVisible({ timeout: 15_000 })
  await chat.locator('.topos-agent-chat-topbar-icon').first().click()
  await chat.locator('button[aria-label="New project"]').first().click()
  const form = page.locator('.topos-agent-project-form')
  await expect(form).toBeVisible()
  return form
}

test('opens tooltips, menus and lists of a dialog in front of it, and Escape closes one at a time', async ({ app }) => {
  const { page } = app
  const form = await openProjectDialog(app)

  // a list made with Radix
  await form.locator('button:has(.topos-agent-project-agent-chevron)').click()
  const agents = page.locator('.topos-agent-agent-picker')
  await expectInFront(agents)
  await page.keyboard.press('Escape')
  await expect(agents).toHaveCount(0)
  await expect(form).toBeVisible()
  await form.locator('button:has(.topos-agent-project-agent-chevron)').click()
  await expectInFront(agents)

  // the settings over it, with a tooltip
  await agents.getByText('Manage all').click()
  const settings = page.locator('.topos-modal-page')
  await settings.getByRole('button', { name: 'Close' }).hover()
  await expectInFront(tooltip(page))
  await page.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)
  await expect(form).toBeVisible()

  // a menu, in a dialog over the dialog
  await expect(agents).toHaveCount(0)
  await form.getByRole('button', { name: 'Edit scope' }).click()
  const row = dialogs(page).locator('[role="treeitem"]').first()
  await row.focus()
  await page.keyboard.press('Enter')
  await expectInFront(menu(page))
  await expect(dialogs(page)).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(menu(page)).toHaveCount(0)
  await expect(dialogs(page)).toHaveCount(2)
  await expect(row).toBeFocused()

  // a press on the backdrop closes the menu, the next one the dialog
  await page.keyboard.press('Enter')
  await expect(menu(page)).toBeVisible()
  await page.mouse.click(20, 400)
  await expect(menu(page)).toHaveCount(0)
  await expect(dialogs(page)).toHaveCount(2)
  await page.mouse.click(20, 400)
  await expect(dialogs(page)).toHaveCount(1)

  await form.getByRole('button', { name: 'Edit scope' }).click()
  await row.focus()
  await page.keyboard.press('Enter')
  await menu(page).locator('.topos-menu-item').first().click()
  await expect(row).toHaveAttribute('aria-selected', 'true')
})

test('gives the focus back to what opened a dialog, also when one dialog led to the next', async ({ app }) => {
  const { page } = app
  await page.evaluate(() => void window.topos!.root.workspace.open('topos:settings/ai/models'))
  const add = page.locator('.topos-setting-card-head button').first()
  await add.focus()
  await page.keyboard.press('Enter')
  await dialogs(page).locator('[data-preset="custom"]').click()
  await expect(dialogs(page).locator('input[type="password"]')).toBeVisible()
  await page.keyboard.press('Escape')
  // the settings, which are one themselves
  await expect(dialogs(page)).toHaveCount(1)
  await expect(add).toBeFocused()
})

test('keeps a notice in front of a dialog, where its button works', async ({ app }) => {
  const { page } = app
  await page.locator('.topos-files .topos-row[data-path="Target.md"]').click({ button: 'right' })
  await menu(page).locator('.topos-menu-item', { hasText: 'Delete' }).click()
  const notice = page.locator('.topos-notice:not([data-exiting])')
  await expect(notice).toBeVisible()
  await page.keyboard.press('ControlOrMeta+p')
  await expect(page.locator('.topos-palette')).toBeVisible()
  await expectInFront(notice)
  await notice.getByRole('button', { name: 'Undo' }).click()
  await expect(notice).toHaveCount(0)
  await expect.poll(() => app.read('Target.md').catch(() => '')).toContain('Target body.')
  await expect(page.locator('.topos-palette')).toBeVisible()
})

test('puts nothing unseen over the title bar, which would keep it from moving the window on a Mac', async ({ app: { page } }) => {
  const shown = page.locator('[popover]:popover-open')
  await expect(shown.first()).toBeAttached()
  const backdrops = await shown.evaluateAll((layers) => layers.map((layer) => getComputedStyle(layer, '::backdrop').display))
  expect(new Set(backdrops)).toEqual(new Set(['none']))
})

test('puts a notice where it covers no button, over the chat, a board and a dialog', async ({ app }) => {
  const { page } = app
  const notice = page.locator('.topos-notice:not([data-exiting])')
  const covered = () =>
    page.evaluate(() => {
      const under = document.querySelector('dialog[open]') ?? document
      const notices = [...document.querySelectorAll('.topos-notice')].map((element) => element.getBoundingClientRect())
      return [...under.querySelectorAll('button, [role="button"], input, [contenteditable="true"]')]
        .filter((element) => !element.closest('.topos-notice, .cm-editor') && element.checkVisibility({ visibilityProperty: true }))
        .filter((element) => {
          const box = element.getBoundingClientRect()
          return notices.some((n) => box.left < n.right && box.right > n.left && box.top < n.bottom && box.bottom > n.top)
        })
        .map((element) => element.getAttribute('aria-label') ?? element.className)
    })
  const drop = async (path: string) => {
    await page.locator(`.topos-files .topos-row[data-path="${path}"]`).click({ button: 'right' })
    await menu(page).locator('.topos-menu-item', { hasText: 'Delete' }).click()
    await expect(notice).toBeVisible()
  }

  await page.locator('[data-action="agent.open"]').click()
  await expect(page.locator('.topos-agent-chat-view .topos-agent-chat-footer [contenteditable="true"]')).toBeVisible({ timeout: 15_000 })
  await drop('Target.md')
  await expectInFront(notice)
  expect(await covered()).toEqual([])

  await page.evaluate(() => void window.topos!.root.workspace.open('topos:settings/ai/models'))
  await expect(dialogs(page).locator('.topos-setting-card').first()).toBeVisible()
  await expectInFront(notice)
  expect(await covered()).toEqual([])
  await page.keyboard.press('Escape')
  await expect(dialogs(page)).toHaveCount(0)

  // with no dock there, it lies on the page, whose controls may be along that edge
  await app.write('Board.yoloboard', JSON.stringify({ nodes: [], edges: [] }))
  await app.open('Board.yoloboard')
  await page.locator('.topos-dock-toggle[data-edge="right"] button').click()
  await expect(stagePane(page).locator('.topos-whiteboard-controls')).toBeVisible()
  await expect(notice).toBeVisible()
  expect(await covered()).toEqual([])
})

test('keeps menus and tooltips inside the window at its right and bottom edges', async ({ app }) => {
  const { page } = app
  await app.write('Board.yoloboard', JSON.stringify({ nodes: [], edges: [] }))
  await page.locator('.topos-files .topos-row[data-path="Board.yoloboard"]').waitFor()
  await app.open('Board.yoloboard')
  const board = stagePane(page).locator('.topos-whiteboard-viewport')
  const box = (await board.boundingBox())!
  await board.click({ button: 'right', position: { x: box.width - 4, y: box.height - 4 } })
  await expectInFront(menu(page))
  await page.keyboard.press('Escape')

  // the bar of cards is at the bottom of the window: its tooltips go above it
  const note = stagePane(page).getByRole('button', { name: 'Add note' })
  await note.hover()
  await expectInFront(tooltip(page))
  expect((await tooltip(page).boundingBox())!.y).toBeLessThan((await note.boundingBox())!.y)

  // a button's menu opens above it when there is no room below, and lines up with it
  await app.open('Welcome.md')
  const mode = page.locator('.topos-statusbar [data-item="mode"]')
  await mode.click()
  await expectInFront(menu(page))
  const opened = (await menu(page).boundingBox())!
  expect(opened.y + opened.height).toBeLessThanOrEqual((await mode.boundingBox())!.y)
})

test('keeps a menu at the row it was opened on while the list scrolls', async ({ app }) => {
  const { page } = app
  for (let i = 10; i < 60; i++) await app.write(`Note ${i}.md`, 'x')
  const files = page.locator('.topos-files')
  const row = files.locator('.topos-row[data-path="Note 30.md"]')
  await row.scrollIntoViewIfNeeded()
  await row.click({ button: 'right' })
  await expect(menu(page)).toBeVisible()
  const apart = async () => Math.round((await menu(page).boundingBox())!.y - (await row.boundingBox())!.y)
  const top = async () => (await row.boundingBox())!.y
  const before = { apart: await apart(), top: await top() }
  await row.evaluate((element) => {
    let scroller = element.parentElement!
    while (scroller.scrollHeight <= scroller.clientHeight || getComputedStyle(scroller).overflowY === 'visible')
      scroller = scroller.parentElement!
    scroller.scrollTop += 60
  })
  await expect.poll(top).toBeLessThan(before.top - 40)
  await expect.poll(apart).toBe(before.apart)
  await expectInFront(menu(page))
})

test('shows the completions of a card beyond the edge of its board', async ({ app }) => {
  const { page } = app
  await app.write('Board.yoloboard', JSON.stringify({ nodes: [], edges: [] }))
  await page.locator('.topos-files .topos-row[data-path="Board.yoloboard"]').waitFor()
  await app.open('Board.yoloboard')
  const board = stagePane(page).locator('.topos-whiteboard-viewport')
  const box = (await board.boundingBox())!
  await board.dblclick({ position: { x: box.width - 60, y: 400 } })
  await page.keyboard.type('a [[')
  const list = page.locator('.cm-tooltip-autocomplete')
  await expectInFront(list)
  const right = () => list.evaluate((element) => element.getBoundingClientRect().right)
  await expect.poll(right).toBeGreaterThan(box.x + box.width)
})
