import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { WINDOW_ENV } from '../../fixtures.ts'
import type {} from '../../../packages/core/src/shared/desktop.ts'

/**
 * The desktop app's vault manager: a window of its own, shown when there is
 * no vault to open at start and from the palette. Desktop only: the browser
 * projects leave out e2e/tests/desktop (playwright.config.ts).
 */

const repo = resolve(import.meta.dirname, '../../..')

let root: string
let app: ElectronApplication | undefined

test.beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'topos-vaults-'))
})

test.afterEach(async () => {
  await app?.close()
  app = undefined
  await rm(root, { recursive: true, force: true })
})

/** Two vaults with a note each, the settings that know them, and one vault whose folder is gone. */
async function seed(): Promise<{ first: string; second: string; gone: string }> {
  const first = join(root, 'First')
  const second = join(root, 'Second')
  const gone = join(root, 'Gone')
  for (const vault of [first, second]) {
    await mkdir(vault, { recursive: true })
    await writeFile(join(vault, 'Note.md'), '# Note\n')
  }
  await mkdir(join(root, 'user'), { recursive: true })
  await writeFile(
    join(root, 'user', 'topos-desktop.json'),
    JSON.stringify({
      vault: gone,
      vaults: [
        { path: first, opened: '2026-12-02T00:00:00.000Z' },
        { path: second, opened: '2026-12-01T00:00:00.000Z' },
        { path: gone, opened: '2026-11-01T00:00:00.000Z' },
      ],
    }),
  )
  return { first, second, gone }
}

async function launch(): Promise<Page> {
  app = await electron.launch({
    // English on any system: macOS takes the language from AppleLanguages, Linux from LANG
    args: [
      join(repo, 'apps/desktop'),
      '--user-data-dir',
      join(root, 'user'),
      ...(process.platform === 'darwin' ? ['-AppleLanguages', '(en-US)'] : []),
    ],
    env: { ...process.env, ...WINDOW_ENV, LANG: 'en_US.UTF-8' },
  })
  const page = await app.firstWindow()
  await page.waitForSelector('.topos-launcher')
  return page
}

/** The one window showing a vault, once it is there (and, when switching, once `previous` is gone). */
async function vaultWindow(previous?: Page): Promise<Page> {
  const vaults = () => app!.windows().filter((window) => !window.url().startsWith('topos:') && window !== previous)
  await expect.poll(() => vaults().length).toBe(1)
  if (previous) await expect.poll(() => previous.isClosed()).toBe(true)
  const page = vaults()[0]!
  // the workbench, not the file tree: a new vault is empty and shows no tree
  await page.waitForSelector('.topos-workbench')
  return page
}

const settings = async () => JSON.parse(await readFile(join(root, 'user', 'topos-desktop.json'), 'utf8')) as { vault?: string }

test('welcomes a first launch with no vault @smoke', async () => {
  const page = await launch()
  await expect(page.getByRole('heading', { name: 'Welcome to Topos' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'New vault' })).toBeVisible()
})

test('lists the vaults when the last one is gone, and opens the one chosen @smoke', async () => {
  const { first } = await seed()
  const page = await launch()
  await expect(page.locator('.topos-launcher-card:not([data-new])')).toHaveCount(2)
  await expect(page.locator('.topos-launcher-row-name')).toHaveText(['First', 'Gone', 'Second'])
  await expect(page.locator('.topos-launcher-row', { hasText: 'Gone' })).toContainText('Folder not found')
  await page.locator('.topos-launcher-card', { hasText: 'First' }).click()
  const vault = await vaultWindow()
  await expect(vault.locator('.topos-files .topos-row[data-path="Note.md"]')).toBeVisible()
  // the manager closed, and the vault is the one opened at start now
  await expect.poll(() => app!.windows().length).toBe(1)
  expect((await settings()).vault).toBe(first)
})

test('switches vaults from the palette, keeping the open one safe from deletion @smoke', async () => {
  const { first, second } = await seed()
  let page = await launch()
  await page.locator('.topos-launcher-card', { hasText: 'First' }).click()
  const vault = await vaultWindow()

  await vault.keyboard.press('ControlOrMeta+P')
  await vault.keyboard.type('Open another vault')
  await vault.keyboard.press('Enter')
  await expect.poll(() => app!.windows().some((window) => window.url().startsWith('topos:'))).toBe(true)
  page = app!.windows().find((window) => window.url().startsWith('topos:'))!
  await page.waitForSelector('.topos-launcher')

  // the open vault cannot be deleted
  await page.locator('.topos-launcher-row', { hasText: 'First' }).locator('.topos-launcher-row-main').click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Delete vault' })).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Escape')

  // another one asks once more before going to the trash; Escape takes that back
  await page.locator('.topos-launcher-row', { hasText: 'Second' }).locator('.topos-launcher-row-main').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete vault' }).click()
  await expect(page.getByRole('menuitem', { name: 'Confirm delete' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menuitem', { name: 'Delete vault' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(existsSync(second)).toBe(true)

  // choosing another replaces the open vault's window
  await page.locator('.topos-launcher-row', { hasText: 'Second' }).locator('.topos-launcher-row-main').click()
  await expect.poll(async () => (await settings()).vault).toBe(second)
  const next = await vaultWindow(vault)
  await expect(next.locator('.topos-files .topos-row[data-path="Note.md"]')).toBeVisible()
  expect(new URL(next.url()).port).not.toBe(new URL(vault.url()).port)
  expect(first).not.toBe(second)
})

test('takes a missing vault off the list @smoke', async () => {
  await seed()
  const page = await launch()
  await page.locator('.topos-launcher-row', { hasText: 'Gone' }).getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Remove from list' }).click()
  await expect(page.locator('.topos-launcher-row-name')).toHaveText(['First', 'Second'])
})

test('makes a new vault and opens it @smoke', async () => {
  await seed()
  const page = await launch()
  await page.locator('.topos-launcher-card[data-new]').click()
  await page.getByLabel('Name', { exact: true }).fill('Fresh')
  // the default place is Documents; the test makes it in its own folder through the bridge instead
  // the manager closes before the call returns, so its result never arrives; the window and folder below are the check
  void page.evaluate((parent) => window.toposDesktop!.create('Fresh', parent), root).catch(() => {})
  await vaultWindow()
  expect(existsSync(join(root, 'Fresh'))).toBe(true)
})

test('quits also while a vault is being opened, leaving nothing running @smoke', async () => {
  const { second } = await seed()
  const page = await launch()
  await page.evaluate((path) => void window.toposDesktop!.open(path).catch(() => {}), second)
  // its host has been started, and takes longer than this to be ready
  await expect.poll(async () => (await settings()).vault).toBe(second)
  const process = app!.process()
  await app!.close()
  app = undefined
  expect(process.exitCode ?? process.signalCode).not.toBeNull()
})
