import { expect, stagePane, test } from '../../fixtures.ts'

test('a board on screen stays as it is while the settings window clears what was kept of it @smoke', async ({ app }) => {
  const { page } = app
  const found: string[] = []
  page.on('pageerror', (error) => found.push(error.message))
  page.on('console', (message) => message.type() === 'error' && found.push(message.text()))
  const text = (i: number) => `**Card ${i}**\n\nAnts build bridges and rafts of themselves.`
  const nodes = Array.from({ length: 9 }, (_, i) => ({
    id: `n${i}`,
    type: 'text',
    x: 20 + (i % 3) * 190,
    y: 60 + Math.floor(i / 3) * 150,
    w: 180,
    h: 140,
    text: text(i),
  }))
  await app.write('Board.yoloboard', JSON.stringify({ version: 1, camera: { x: 0, y: 0, scale: 1 }, nodes, edges: [] }))
  await app.open('Board.yoloboard')
  const viewport = stagePane(page).locator('.topos-whiteboard-viewport')
  await expect(viewport).toBeVisible()

  const settings = await app.settings('whiteboard')
  const total = settings.locator('.topos-whiteboard-cache-total')
  // counted as it is written, without the page being opened again; a machine without a GPU has nothing to keep
  const gpu = await page.evaluate(
    async () => (await (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter()) != null,
  )
  if (gpu) await expect(total).toHaveText(/^[1-9]/, { timeout: 15_000 })
  else await expect(total).toHaveText('0 B')
  const before = await viewport.screenshot()
  if (gpu) await settings.locator('.topos-settings-body .topos-setting:last-child button').click()
  await expect(total).toHaveText('0 B')
  await page.waitForTimeout(500)
  expect(Buffer.compare(await viewport.screenshot(), before)).toBe(0)
  // it goes on being changed
  await viewport.dblclick({ position: { x: 100, y: 120 } })
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' And more.')
  await page.keyboard.press('Escape')
  await expect.poll(() => app.read('Board.yoloboard')).toContain('And more.')
  if (gpu) await expect(total).toHaveText(/^[1-9]/, { timeout: 15_000 })
  expect(found).toEqual([])
})
