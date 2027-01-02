import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { startFakeModelServer, type FakeModelServer } from '../../packages/models/src/testing/index.ts'
import { expect, test, type ToposApp } from '../fixtures.ts'

let fake: FakeModelServer
test.beforeEach(async () => void (fake = await startFakeModelServer()))
test.afterEach(() => fake.stop())

/** The settings of the models. What is pressed is found by what it is, not by its text: the desktop speaks the system's language. */
const settings = (page: Page) => {
  const dialog = page.locator('dialog.topos-dialog[open]')
  const provider = page.locator('.topos-models-provider')
  return {
    dialog,
    provider,
    submit: dialog.locator('button[type="submit"]'),
    chat: provider.locator('.topos-models-list').first(),
    embedding: provider.locator('.topos-models-list').last(),
    defaultModel: page.locator('.topos-setting-card').last().locator('select').first(),
  }
}

const openSettings = (app: ToposApp) => app.settings('ai/models')

async function addRelay(app: ToposApp) {
  const page = await openSettings(app)
  const { dialog, submit, provider } = settings(page)
  await page.locator('.topos-setting-card-head button').click()
  await dialog.locator('[data-preset="custom"]').click()
  await dialog.locator('input[type="password"]').fill(fake.key)
  await dialog.locator('input[inputmode="url"]').fill(`${fake.url}/v1`)
  await submit.click()
  await expect(dialog).toHaveCount(0)
  await expect(provider).toHaveCount(1)
  return page
}

const config = async (app: ToposApp) => JSON.parse(await app.read('.topos/config/models.json')) as Record<string, { model: string }[]>

test('adds a provider of the person’s own with its models, tries them out, and has them after a restart @smoke', async ({ app }) => {
  const page = await addRelay(app)
  const { dialog, submit, chat, embedding, defaultModel } = settings(page)
  await chat.locator('button').nth(1).click()
  await dialog.getByRole('combobox').first().click()
  await dialog.getByRole('option', { name: 'fake-answer' }).click()
  await submit.click()
  // one on its way out would still be found
  await expect(dialog).toHaveCount(0)
  await chat.locator('button').nth(1).click()
  await dialog.getByRole('radio').nth(1).click()
  await dialog.locator('label', { hasText: 'fake-silent' }).click()
  await dialog.locator('label', { hasText: 'fake-broken' }).click()
  await dialog.locator('.topos-dialog-actions button').last().click()
  await expect(chat.locator('tbody tr')).toHaveCount(3)
  await expect(dialog).toHaveCount(0)

  await embedding.locator('button').first().click()
  // the whole list shows, though the dialog ends above its last entry
  await dialog.getByRole('combobox').first().click()
  await expect(dialog.getByRole('option', { name: 'fake-embedding' })).toBeVisible()
  await page.keyboard.type('embedding')
  await page.keyboard.press('ArrowDown')
  await expect(dialog.getByRole('option', { name: 'fake-embedding' })).toHaveAttribute('data-at', 'true')
  await page.keyboard.press('Enter')
  await submit.click()
  await expect(embedding.locator('tbody tr')).toContainText('3')
  await expect(dialog).toHaveCount(0)

  await chat.locator('button').first().click()
  await dialog.locator('.topos-models-test-summary button').click()
  const row = (model: string) => dialog.locator(`[data-model="${model}"] .topos-models-status`)
  await expect(row('fake-answer')).toHaveAttribute('data-status', 'ok')
  await expect(row('fake-broken')).toHaveAttribute('data-status', 'fail')
  await expect(row('fake-embedding')).toHaveAttribute('data-status', 'ok')
  await expect(row('fake-silent')).toHaveAttribute('data-status', 'testing')
  // leaving hangs up on the one that is still asked
  const silent = () => fake.requests.find(({ body }) => body.model === 'fake-silent')
  expect(silent()?.cut).toBe(false)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => silent()?.cut).toBe(true)

  await defaultModel.selectOption({ label: 'fake-broken' })
  await expect.poll(async () => (await config(app)).defaults).toMatchObject({ chat: { model: 'fake-broken' } })
  await app.restart()
  const again = settings(await openSettings(app))
  await expect(again.defaultModel.locator('option:checked')).toHaveText('fake-broken')
  await again.provider.locator('.topos-models-provider-name').click()
  await expect(again.chat.locator('tbody tr')).toHaveCount(3)
  await again.chat.locator('button').first().click()
  await again.dialog.locator('[data-model="fake-answer"] button').last().click()
  await expect(again.dialog.locator('[data-model="fake-answer"] .topos-models-status')).toHaveAttribute('data-status', 'ok')
})

test('keeps the key on the host, for the person’s eyes only', async ({ app }) => {
  await addRelay(app)
  const received: (string | Buffer)[] = []
  app.page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => void received.push(payload)))
  await app.page.reload()
  await openSettings(app)
  const { dialog, provider } = settings(app.page)
  await provider.waitFor()
  await provider.locator('.topos-models-row-actions button').first().click()
  // it says that there is a key, and nothing of it
  await expect(dialog.locator('.topos-models-key button')).toBeVisible()
  await expect(dialog.locator('input[type="password"]')).toHaveValue('')
  expect(received.length).toBeGreaterThan(0)
  expect(received.filter((payload) => payload.includes(fake.key))).toEqual([])

  const keys = join(app.data, 'model-keys')
  const [file] = await readdir(keys)
  expect(await readFile(join(keys, file!), 'utf8')).toContain(fake.key)
  if (process.platform !== 'win32') expect((await stat(join(keys, file!))).mode & 0o777).toBe(0o600)
  for (const entry of await readdir(app.vault, { recursive: true, withFileTypes: true }))
    if (entry.isFile()) expect(await readFile(join(entry.parentPath, entry.name), 'utf8')).not.toContain(fake.key)

  // a new host has to be given it anew
  await dialog.locator('input[inputmode="url"]').fill('https://elsewhere.invalid/v1')
  await expect(dialog.locator('.topos-field-note[data-tone="danger"]')).toBeVisible()
  await dialog.locator('.topos-dialog-actions button').first().click()

  await provider.locator('.topos-models-row-actions button').nth(1).click()
  await app.page.keyboard.press('Escape')
  await expect(provider.getByRole('alertdialog')).toHaveCount(0)
  await provider.locator('.topos-models-row-actions button').nth(1).click()
  await provider.getByRole('alertdialog').getByRole('button').last().click()
  await expect(provider).toHaveCount(0)
  await expect.poll(() => readdir(keys)).toEqual([])
})

test('sorts the models of a provider by dragging, and keeps the one in use', async ({ app }) => {
  await addRelay(app)
  const { dialog, chat, defaultModel } = settings(app.page)
  await chat.locator('button').nth(1).click()
  await dialog.getByRole('radio').nth(1).click()
  await dialog.locator('.topos-models-batch-head input').check()
  await dialog.locator('.topos-dialog-actions button').last().click()
  const rows = chat.locator('tbody tr')
  await expect(rows).toHaveCount(5)
  const names = async () => (await config(app)).chatModels!.map(({ model }) => model)
  const before = await names()
  const [from, to] = [(await rows.first().boundingBox())!, (await rows.nth(2).boundingBox())!]
  await app.page.mouse.move(from.x + 40, from.y + 10)
  await app.page.mouse.down()
  await app.page.mouse.move(to.x + 40, to.y + 10, { steps: 8 })
  await app.page.mouse.up()
  await expect.poll(names).toEqual([before[1], before[2], before[0], ...before.slice(3)])

  await defaultModel.selectOption({ label: before[4]! })
  // a click within moments of the drop is taken for its end
  await expect(async () => {
    await rows.nth(4).getByRole('switch').click()
    await expect(app.page.locator('.topos-notice').first()).toBeVisible({ timeout: 500 })
  }).toPass()
  await expect(rows.nth(4).getByRole('switch')).toBeChecked()
  await rows.nth(4).locator('button').last().click()
  await expect(rows).toHaveCount(5)
  await rows.first().locator('button').last().click()
  await expect(rows).toHaveCount(4)
})

test('without a model, a page that needs one leads to where to add it, in the dialog the settings are open in', async ({
  app: { page },
}) => {
  await page.evaluate(() => void window.topos!.root.workspace.open('topos:settings/ai/writing'))
  const modal = page.locator('dialog[open]')
  await modal.locator('.topos-setting-card[data-tone="notice"] button').click()
  await expect(modal.locator('.topos-settings-body')).toHaveAttribute('data-section', 'ai/models')
  await expect(modal).toHaveCount(1)
})

test('the mark of the chosen tab glides to the next one, and what it shows never leaves a gap while it loads', async ({
  app: { page },
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.evaluate(() => void window.topos!.root.workspace.open('topos:settings/ai/models'))
  const tabs = page.locator('.topos-settings-tabs')
  await expect(tabs.locator('.topos-glider')).toBeVisible()
  // the code of a tab comes late
  await page.route(/assets\/WritingSettings.*\.js/, async (route) => {
    await new Promise((done) => setTimeout(done, 300))
    await route.continue()
  })
  const seen = await tabs.evaluate(async (element) => {
    const mark = element.querySelector('.topos-glider')!
    const [first, chosen] = ['ai/models', 'ai/writing'].map((id) => element.querySelector<HTMLElement>(`[data-value="${id}"]`)!)
    const left = (of: Element) => of.getBoundingClientRect().left
    /** How far it is on its way, from 0 to 1, also while the dialog around it still comes in. */
    const way = () => (left(mark) - left(first!)) / (left(chosen!) - left(first!))
    let empty = 0
    const observer = new MutationObserver(() => {
      if (!document.querySelector('.topos-settings-section')?.childElementCount) empty++
    })
    observer.observe(document.querySelector('.topos-settings-main')!, { childList: true, subtree: true })
    // told when it fails: whether the mark was given another place, and what became of its way there
    const course: string[] = []
    const began = performance.now()
    const note = (what: string) => course.push(`${Math.round(performance.now() - began)} ms: ${what}`)
    for (const type of ['transitionrun', 'transitionend', 'transitioncancel'] as const) mark.addEventListener(type, () => note(type))
    new MutationObserver(() => note(mark.getAttribute('style')!)).observe(mark, { attributes: true, attributeFilter: ['style'] })
    const before = way()
    const glide = () =>
      mark.getAnimations().find((animation) => animation instanceof CSSTransition && animation.transitionProperty === 'transform')
    const until = async (done: () => boolean) => {
      for (const end = performance.now() + 3000; !done() && performance.now() < end;) await new Promise(requestAnimationFrame)
    }
    // taken as the mark is given its new place: where frames are slow, the whole way may pass between two of them
    const moving = await new Promise<Animation | undefined>((done) => {
      const placed = new MutationObserver(() => glide() && done(glide()))
      placed.observe(mark, { attributes: true, attributeFilter: ['style'] })
      setTimeout(done, 3000)
      chosen!.click()
    })
    let between: number | undefined
    if (moving) {
      // held at a moment of its way: where frames are slow, none may be drawn between its ends
      moving.pause()
      moving.currentTime = 60
      between = way()
      moving.play()
      await moving.finished
    }
    await until(() => document.querySelector('.topos-settings-body')?.getAttribute('data-section') === 'ai/writing')
    observer.disconnect()
    return { before, between, after: way(), empty, course: course.join('\n') }
  })
  expect(seen.empty).toBe(0)
  expect(seen.before).toBeCloseTo(0, 1)
  expect(seen.between, seen.course).toBeGreaterThan(0.1)
  expect(seen.between).toBeLessThan(0.9)
  expect(seen.after).toBeCloseTo(1, 1)
  await expect(page.locator('.topos-settings-body')).toHaveAttribute('data-section', 'ai/writing')
})
