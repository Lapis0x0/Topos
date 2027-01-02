import { expect, settingsWindow, test } from '../../fixtures.ts'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { WINDOW_ENV } from '../../fixtures.ts'

/** The settings in their own window, a second client of the open vault's host. */

const repo = resolve(import.meta.dirname, '../../..')
let root: string
let app: ElectronApplication
let main: Page
const vault = () => join(root, 'vault')
const config = (name: string) => readFile(join(vault(), `.topos/config/${name}.json`), 'utf8').catch(() => '')

async function launch() {
  app = await electron.launch({
    args: [join(repo, 'apps/desktop'), '--vault', vault(), '--user-data-dir', join(root, 'user')],
    env: { ...process.env, ...WINDOW_ENV },
  })
  main = await app.firstWindow()
  await main.waitForSelector('.topos-files .topos-row')
}

test.beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'topos-settings-'))
  await mkdir(vault())
  await writeFile(join(vault(), 'Note.md'), '# Note\n\nA line.\n')
  await mkdir(join(vault(), '.topos/config'), { recursive: true })
  await writeFile(join(vault(), '.topos/config/general.json'), '{"language":"en"}')
  await launch()
})
test.afterEach(async () => {
  await app.close()
  await rm(root, { recursive: true, force: true })
})

/** Press the settings' button, and wait for their window. */
async function open(): Promise<Page> {
  await main.locator('.topos-settings-button').click()
  await expect.poll(() => settingsWindow(app) !== undefined).toBe(true)
  const page = settingsWindow(app)!
  await page.waitForSelector('.topos-settings-section > *')
  return page
}
const closed = () => expect.poll(() => app.windows().length).toBe(1)
/** Close it with a key. The window may be gone before the key is up. */
const leave = async (page: Page, key: string) => {
  await page.keyboard.press(key).catch(() => {})
  await closed()
}
const section = (page: Page) => page.locator('.topos-settings-body')

const bounds = (change?: { x: number; y: number; width: number; height: number }) =>
  app.evaluate(({ BrowserWindow }, change) => {
    const window = BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('settings='))!
    if (change) window.setBounds(change)
    return window.getBounds()
  }, change)

test('changes the settings in a window of their own, at once in both, and finds its place again @smoke', async () => {
  const settings = await open()
  await expect(main.locator('.topos-settings-page')).toHaveCount(0)

  // each way: a choice here shows there, and what is changed there shows here
  await settings.locator('.topos-settings-body [data-value="zh"]').click()
  await expect(main.locator('.topos-dock-tab[data-address="/"] button')).toHaveAttribute('aria-label', '文件')
  await expect(settings.locator('.topos-settings-title')).toHaveText('通用')
  await settings.locator('[data-section="appearance"]').click()
  const ribbon = settings.locator('.topos-settings-body').getByRole('switch')
  await expect(ribbon).toBeChecked()
  await main.locator('.topos-ribbon').click({ button: 'right', position: { x: 20, y: 300 } })
  await main.locator('.topos-menu:not([data-exiting]) [data-id="hide"]').click()
  await expect(ribbon).not.toBeChecked()
  await ribbon.click()
  await expect(main.locator('.topos-ribbon')).toBeVisible()

  await settings.locator('[data-section="plugins"]').click()
  await settings.locator('button[data-plugin="wikilinks"]').click()
  await expect.poll(() => main.evaluate(() => window.topos!.enabled('wikilinks'))).toBe(false)
  await settings.locator('[data-section="hotkeys"]').click()
  await settings.locator('.topos-hotkey[data-action="app.palette"] .topos-hotkey-keys').click()
  await settings.keyboard.press('Alt+KeyK')
  await expect.poll(() => config('hotkeys')).toContain('"app.palette": "Alt+')
  await main.keyboard.press('Alt+KeyK')
  await expect(main.locator('.topos-palette')).toBeVisible()
  await main.keyboard.press('Escape')

  // asked for again, from elsewhere, the same window goes there
  await main.evaluate(() => void window.topos!.root.workspace.open('topos:settings/ai/others'))
  await expect(section(settings)).toHaveAttribute('data-section', 'ai/others')
  expect(app.windows()).toHaveLength(2)

  const place = { x: 140, y: 120, width: 820, height: 560 }
  const moved = await bounds(place)
  // Escape is the search's first, then the window's
  await settings.locator('.topos-settings-side input').fill('x')
  await settings.keyboard.press('Escape')
  await expect(settings.locator('.topos-settings-nav')).toBeVisible()
  await leave(settings, 'Escape')

  const again = await open()
  await expect(section(again)).toHaveAttribute('data-section', 'ai/others')
  expect(await bounds()).toEqual(moved)
  await leave(again, 'ControlOrMeta+w')
  await app.close()
  await launch()
  await open()
  expect(await bounds()).toEqual(moved)
})

test('keeps what was typed when closed at once, and never the layout of the vault’s window @smoke', async () => {
  await main.locator('.topos-files .topos-row[data-path="Note.md"]').click()
  const layout = () => readFile(join(vault(), '.topos/workspace/desktop.json'), 'utf8').catch(() => '')
  await expect.poll(layout).toContain('"Note.md"')
  const before = await layout()
  const settings = await open()
  await main.evaluate(() => void window.topos!.root.workspace.open('topos:settings/ai/models'))
  await settings.locator('textarea').last().fill('Answer in verse.')
  // the window's own button
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((window) => window.webContents.getURL().includes('settings='))!
      .close(),
  )
  await closed()
  expect(await config('agent')).toContain('Answer in verse.')
  await main.waitForTimeout(700)
  expect(await layout()).toBe(before)

  // what is opened from there opens in the vault's window
  const again = await open()
  await again.evaluate(() => void window.topos!.root.workspace.open('Note.md'))
  await expect(main.locator('.topos-tabbar[data-area="stage"] [data-address="Note.md"]')).toHaveCount(2)
  // they go with the vault's window, and then the app does
  const gone = app.waitForEvent('close')
  await main.evaluate(() => window.close())
  await gone
  await launch()
})

test('moves its window by the empty top on either side of the tabs, and not by the tabs @smoke', async () => {
  test.skip(process.platform !== 'darwin', 'elsewhere the window has a title bar')
  const page = await open()
  const tops = (tabs: boolean) =>
    page.evaluate((tabs) => {
      // what the nearest element that says so makes of a point, `app-region` not being inherited
      const at = (x: number, y: number) => {
        for (let el = document.elementFromPoint(x, y); el; el = el.parentElement) {
          const region = getComputedStyle(el).getPropertyValue('-webkit-app-region')
          if (region !== 'none') return region
        }
        return 'none'
      }
      const header = document.querySelector('.topos-settings-header')!.getBoundingClientRect()
      const middle = header.top + header.height / 2
      // over the list, where the window's buttons are
      const side = getComputedStyle(document.querySelector('.topos-settings-side')!, '::before').getPropertyValue('-webkit-app-region')
      if (!tabs) return [side, at(header.right - 40, middle)]
      const strip = document.querySelector('.topos-settings-tabs')!.getBoundingClientRect()
      const ends = [header.left + 10, strip.left - 6, strip.right + 6, header.right - 20]
      return [side, ...ends.map((x) => at(x, middle)), at(strip.left + 20, middle), at(strip.right - 20, middle)]
    }, tabs)
  expect(await tops(false)).toEqual(['drag', 'drag'])
  await page.locator('[data-section="ai"]').click()
  await expect(section(page)).toHaveAttribute('data-section', 'ai/models')
  expect(await tops(true)).toEqual(['drag', 'drag', 'drag', 'drag', 'drag', 'no-drag', 'no-drag'])
  // a layer over the whole window would take the drag away, seen or not
  const backdrops = await page.evaluate(() =>
    [...document.querySelectorAll('[popover]:popover-open')].map((layer) => getComputedStyle(layer, '::backdrop').display),
  )
  expect(backdrops.filter((display) => display !== 'none')).toEqual([])
})
