import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'
import { settingsWindow, WINDOW_ENV } from '../../fixtures.ts'
import { startFakeModelServer } from '../../../packages/models/src/testing/index.ts'

/** What only the desktop app does: the host asks Electron which proxy the system has. */

const repo = resolve(import.meta.dirname, '../../..')

test('reaches a model provider by the proxy of the system @smoke', async () => {
  const fake = await startFakeModelServer()
  const root = await mkdtemp(join(tmpdir(), 'topos-proxy-'))
  const vault = join(root, 'vault')
  await mkdir(join(vault, '.topos/config'), { recursive: true })
  await writeFile(
    join(vault, '.topos/config/models.json'),
    JSON.stringify({
      providers: [{ id: 'away', name: 'Away', preset: 'custom', api: 'openai-compatible', baseUrl: 'http://models.invalid/v1' }],
    }),
  )
  await writeFile(join(vault, 'Note.md'), '# Note\n')
  const app = await electron.launch({
    // Chromium takes this for the system's settings; the fake server plays the proxy and what is behind it
    args: [`--proxy-server=${new URL(fake.url).host}`, join(repo, 'apps/desktop'), '--vault', vault, '--user-data-dir', join(root, 'user')],
    env: { ...process.env, ...WINDOW_ENV },
  })
  try {
    await (await app.firstWindow()).locator('.topos-settings-button').click()
    await expect.poll(() => settingsWindow(app) !== undefined).toBe(true)
    const page = settingsWindow(app)!
    await page.locator('.topos-settings-nav [data-section="ai"]').click()
    const provider = page.locator('.topos-models-provider')
    const dialog = page.locator('dialog.topos-dialog[open]')
    await provider.locator('.topos-models-row-actions button').first().click()
    await dialog.locator('input[type="password"]').fill(fake.key)
    await dialog.locator('button[type="submit"]').click()
    await expect(dialog).toHaveCount(0)
    await provider.locator('.topos-models-provider-name').click()
    await provider.locator('.topos-models-list').first().locator('button').nth(1).click()
    await dialog.getByRole('combobox').first().click()
    await expect(dialog.getByRole('option', { name: 'fake-answer' })).toBeVisible()
    expect(fake.requests[0]!.headers.host).toBe('models.invalid')
  } finally {
    await app.close()
    await fake.stop()
    await rm(root, { recursive: true, force: true })
  }
})
