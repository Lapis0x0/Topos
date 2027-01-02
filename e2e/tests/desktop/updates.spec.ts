import { cp, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'
import { settingsWindow, WINDOW_ENV } from '../../fixtures.ts'

/** The installed app changing to a newer build while a vault is open (apps/desktop/src/builds.ts). */

const repo = resolve(import.meta.dirname, '../../..')

test('changes to a new build in place, with what was typed saved and the tab open @smoke', async () => {
  const root = await mkdtemp(join(tmpdir(), 'topos-updates-'))
  const vault = join(root, 'vault')
  const builds = join(root, 'builds')
  await mkdir(vault)
  await mkdir(builds)
  await writeFile(join(vault, 'Note.md'), 'First line')

  /** The repository's own build under another name, its page marked. */
  const publish = async (id: string, broken = false) => {
    const app = join(builds, id, 'apps')
    await cp(join(repo, 'apps/client/dist'), join(app, 'client/dist'), {
      recursive: true,
      filter: (source) => !source.endsWith('.map'),
    })
    const page = join(app, 'client/dist/index.html')
    await writeFile(page, (await readFile(page, 'utf8')).replace('<body>', `<body data-build="${id}">`))
    await mkdir(join(app, 'server'), { recursive: true })
    if (!broken) await symlink(join(repo, 'apps/server/dist'), join(app, 'server/dist'))
    await writeFile(join(builds, 'next'), JSON.stringify({ id, desktop: 'same' }))
    await rename(join(builds, 'next'), join(builds, 'current.json'))
  }

  const app = await electron.launch({
    args: [join(repo, 'apps/desktop'), '--vault', vault, '--user-data-dir', join(root, 'user')],
    env: { ...process.env, ...WINDOW_ENV, TOPOS_BUILDS: builds },
  })
  try {
    const page = await app.firstWindow()
    await page.locator('.topos-files .topos-row:not([data-exiting])[data-path="Note.md"]').click()
    const text = page.locator('.topos-pane[data-area="stage"]:not([hidden]) .cm-content').first()
    await text.click()
    await page.keyboard.press('End')
    const first = new URL(page.url()).port

    // one that does not start leaves the page alone
    await publish('broken', true)
    await page.keyboard.type(' and more')
    await expect.poll(() => readFile(join(vault, 'Note.md'), 'utf8')).toContain('and more')
    await publish('second')
    await expect(page.locator('body[data-build="second"]')).toBeAttached({ timeout: 20_000 })
    expect(new URL(page.url()).port).not.toBe(first)
    await expect(text).toContainText('First line and more')

    // the caret is where it was, and what is typed next is saved by the new host
    await expect(text).toBeFocused()
    await page.keyboard.type(' again')
    await expect.poll(() => readFile(join(vault, 'Note.md'), 'utf8')).toContain('First line and more again')
    expect(app.windows()).toHaveLength(1)

    // the settings change along, where they are, but not while a form is open in them
    await page.evaluate(() => void window.topos!.root.workspace.open('topos:settings/ai/models'))
    await expect.poll(() => settingsWindow(app) !== undefined).toBe(true)
    const settings = settingsWindow(app)!
    await settings.locator('.topos-setting-card-head button').click()
    const form = settings.locator('dialog.topos-dialog[open]')
    await expect(form).toBeVisible()
    await publish('third')
    await page.waitForTimeout(2500)
    await expect(page.locator('body[data-build="second"]')).toBeAttached()
    await settings.keyboard.press('Escape')
    for (const window of [page, settings]) await expect(window.locator('body[data-build="third"]')).toBeAttached({ timeout: 20_000 })
    await expect(settings.locator('.topos-settings-body')).toHaveAttribute('data-section', 'ai/models')
    expect(new URL(settings.url()).port).toBe(new URL(page.url()).port)
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})
