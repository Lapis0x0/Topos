import { expect, test } from '../fixtures.ts'

/** The settings in their dialog, as the web has them. Their window is in desktop/settings.spec.ts. */

test('opens the settings in one dialog from wherever they are asked for, never in a tab', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  const dialog = page.locator('.topos-modal-page')
  await page.keyboard.press('ControlOrMeta+,')
  await expect(dialog.locator('.topos-settings-body')).toHaveAttribute('data-section', 'general')
  // by its address, as a link would, and where it is open already
  await page.evaluate(() => void window.topos!.root.workspace.open('topos:settings/ai/others'))
  await expect(dialog.locator('.topos-settings-body')).toHaveAttribute('data-section', 'ai/others')
  await expect(dialog).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.topos-tabbar[data-area="stage"] [data-address^="topos:settings"]')).toHaveCount(0)
  // they come back to where they were left
  await app.settings()
  await expect(dialog.locator('.topos-settings-body')).toHaveAttribute('data-section', 'ai/others')
})

test('leaves out the settings of a layout saved while they were a tab', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  await app.open('Target.md', { newTab: true })
  const file = '.topos/workspace/web.json'
  await expect.poll(() => app.read(file).catch(() => '')).toContain('"Target.md"')
  await page.goto('about:blank')
  const { stage, ...rest } = JSON.parse(await app.read(file)) as {
    stage: { tabs: { id: string; address: string; back: object[]; forward: object[] }[]; id: string }
  }
  const [welcome, target] = stage.tabs
  // alone in a pane of its own, where it was the page before, and docked
  const old = {
    kind: 'stack',
    id: 's9',
    active: 't9',
    tabs: [{ ...welcome!, id: 't9', address: 'topos:settings/ai', back: [], forward: [] }],
  }
  const kept = { ...stage, tabs: [welcome, { ...target!, back: [{ address: 'topos:settings/general' }] }] }
  await app.write(
    file,
    JSON.stringify({
      ...rest,
      stage: { kind: 'split', id: 'x9', direction: 'row', sizes: [1, 1], children: [kept, old] },
      current: 't9',
      focused: 's9',
    }),
  )
  await app.restart()
  await expect(app.page.locator('.topos-tabbar[data-area="stage"]')).toHaveCount(1)
  await expect(app.page.locator('.topos-tabbar[data-area="stage"] [data-tab-index]')).toHaveCount(2)
  await expect(app.page.locator('.topos-page-status, .topos-settings-page')).toHaveCount(0)
  await app.page.locator('.topos-tabbar[data-area="stage"] [data-address="Target.md"]').click()
  await expect(app.page.locator('.topos-pane[data-area="stage"]:not([hidden]) .topos-pane-header button').first()).toBeDisabled()
})

test('has the tabs of a page over the middle of its cards, whole in a narrow window too', async ({ app }) => {
  const { page } = app
  await app.settings('ai/others')
  for (const width of [1280, 700]) {
    await page.setViewportSize({ width, height: 700 })
    const middle = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const { left, width } = element.getBoundingClientRect()
          return left + width / 2
        })
    await expect
      .poll(async () => Math.abs((await middle('.topos-settings-tabs')) - (await middle('.topos-setting-panel'))))
      .toBeLessThanOrEqual(1)
    const tabs = page.locator('.topos-settings-tabs')
    expect(await tabs.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
    const [end, close] = [await tabs.boundingBox(), await page.locator('.topos-pane-corner').boundingBox()]
    expect(end!.x + end!.width).toBeLessThanOrEqual(close!.x)
  }
})

test('finds a setting by its name or explanation in every section, and leads to it', async ({ app }) => {
  const { page } = app
  await app.settings()
  const body = page.locator('.topos-settings-body')
  const query = page.locator('.topos-settings-side input')
  const results = page.locator('.topos-settings-result')
  await expect(query).toBeFocused()

  // the keys choose without leaving the field
  await page.keyboard.type('ribbon')
  await expect(results.first()).toContainText('ribbon')
  await page.keyboard.press('Enter')
  await expect(body).toHaveAttribute('data-section', /appearance|hotkeys/)
  await expect(query).toBeFocused()

  // in Chinese, though the interface is English, and behind a tab and a fold
  await query.fill('知识库 分块')
  await results.first().click()
  await expect(body).toHaveAttribute('data-section', 'ai/knowledge')
  await expect(body.locator('.topos-knowledge-advanced .topos-setting[data-sought]')).toBeInViewport()
  await expect(body.locator('[data-sought]')).toHaveCount(0)

  await query.fill('no such thing')
  await expect(page.locator('.topos-settings-none')).toContainText('no such thing')
  // Escape leaves the search, then the settings
  await page.keyboard.press('Escape')
  await expect(page.locator('.topos-settings-nav')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.topos-modal-page')).toHaveCount(0)
})

test('finds every setting there is, and has every one it finds', async ({ app }) => {
  const { page } = app
  // what a switch hides is there when it is on
  await page.evaluate(async () => {
    const { config } = window.topos!.root
    await config.update('agent', { notificationOptions: { enabled: true } })
    await config.update('writing', { idleEnabled: true })
    await config.update('models', {
      providers: [{ id: 'fake', name: 'Fake', preset: 'custom', api: 'openai-compatible', baseUrl: 'http://127.0.0.1:9/v1' }],
      chatModels: [{ providerId: 'fake', model: 'fake' }],
    })
  })
  await app.settings()
  const sections = await page.evaluate(() =>
    window
      .topos!.root.settings.sections.getSnapshot()
      .flatMap(({ id, component, items }) =>
        component ? [{ id, items: items?.((key, params) => window.topos!.root.i18n.t(key, params)) ?? [] }] : [],
      ),
  )
  expect(sections.length).toBeGreaterThanOrEqual(9)
  for (const { id, items } of sections) {
    await page.evaluate((id) => void window.topos!.root.workspace.open(`topos:settings/${id}`), id)
    const body = page.locator(`.topos-settings-body[data-section="${id}"]`)
    await expect(body.locator('.topos-settings-section > *').first()).toBeVisible()
    const folded = body.locator('.topos-knowledge-advanced-toggle[aria-expanded="false"]')
    if (await folded.count()) await folded.click()
    const shown = (selector: string) =>
      body.locator(selector).evaluateAll((all) => all.map((element) => (element as HTMLElement).dataset.setting!))
    // itself, or the switch that would bring it
    await expect
      .poll(async () => {
        const there = await shown('[data-setting]')
        return items.filter(({ label, under }) => !there.includes(label) && !there.includes(under ?? '')).map(({ label }) => label)
      })
      .toEqual([])
    const known = items.map(({ label }) => label)
    expect((await shown('.topos-setting[data-setting]')).filter((label) => !known.includes(label))).toEqual([])
  }
})
