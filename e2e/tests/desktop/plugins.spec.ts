import { expect, stagePane, test } from '../../fixtures.ts'

/** The plugin switches are a file of the vault, which the vault's window, the settings' window and the host all follow. */
test('a plugin switched in the settings window goes and comes back in both windows @smoke', async ({ app }) => {
  const { page } = app
  const board = JSON.stringify({
    version: 1,
    camera: { x: 0, y: 0, scale: 1 },
    nodes: [{ id: 'a', type: 'text', x: 40, y: 100, w: 260, h: 160, text: 'Ants' }],
    edges: [],
  })
  await app.write('Board.yoloboard', board)
  await app.open('Board.yoloboard')
  // the cards themselves may be drawn by the GPU
  const card = stagePane(page).locator('.topos-whiteboard-viewport')
  await expect(card).toBeVisible()

  const settings = await app.settings('ai/agent')
  await settings.locator('[data-section="plugins"]').click()
  const nav = settings.locator('.topos-settings-nav [data-section="ai"]')
  const flip = (id: string) => settings.locator(`button[data-plugin="${id}"]`).click()
  await flip('yolo')
  await expect(nav).toHaveCount(0)
  await expect(page.locator('.topos-ribbon [data-action="agent.open"]')).toHaveCount(0)
  await expect(card).toBeVisible()
  await flip('whiteboard')
  await expect(page.locator('.topos-placeholder')).toBeVisible()

  // the other way round: from the page of the board
  await page.locator('.topos-placeholder button').click()
  await expect(settings.locator('button[data-plugin="whiteboard"]')).toHaveAttribute('aria-checked', 'true')
  await expect(card).toBeVisible()
  await flip('yolo')
  await expect(nav).toBeVisible()
  await expect(page.locator('.topos-ribbon [data-action="agent.open"]')).toBeVisible()
  await settings
    .locator('.topos-setting', { has: settings.locator('button[data-plugin="yolo"]') })
    .getByRole('button')
    .click()
  await expect(settings.locator('.topos-settings-body')).toHaveAttribute('data-section', 'ai/models')
})
