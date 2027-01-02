import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { _electron as electron, test as base, expect, type ElectronApplication, type Page } from '@playwright/test'
import type * as Server from '../apps/server/src/index.ts'

const repo = resolve(import.meta.dirname, '..')

/** The built server (`pnpm build`), the same artifact a deployment runs. */
async function startHost(...args: Parameters<typeof Server.startHost>): Promise<Server.RunningHost> {
  const server = (await import(join(repo, 'apps/server/dist/index.mjs'))) as typeof Server
  return server.startHost(...args)
}

/**
 * For the desktop app: no window on a person's screen. On the virtual screen of a CI machine it is shown:
 * Chromium on Linux draws a hidden one about once a second, and every press waits for two frames.
 */
export const WINDOW_ENV = { TOPOS_HIDE_WINDOW: process.env.CI ? '0' : '1' }

/** The files every test starts with. */
export const VAULT: Record<string, string | Uint8Array> = {
  'Welcome.md': '# Welcome\n\nSee [[Target]] and [[notes/Second|the second note]].\n\nLast line.\n',
  'Target.md': '# Target\n\nTarget body.\n',
  'notes/Second.md': '# Second\n\nSecond body.\n',
  'CRLF.md': '# Windows\r\n\r\nLine one\r\nLine two\r\n',
  'data.xyz': 'not a format Topos knows\n',
}

/** One running Topos (web or desktop, depending on the project) over a fresh vault. */
export interface ToposApp {
  page: Page
  vault: string
  /** The folder for what stays on the machine. */
  data: string
  kind: 'web' | 'desktop'
  read(path: string): Promise<string>
  readBytes(path: string): Promise<Uint8Array>
  write(path: string, content: string | Uint8Array): Promise<void>
  /** Open a file from the file tree and wait for its view. */
  open(path: string, options?: { newTab?: boolean }): Promise<void>
  /** Open the settings with their button, at a section if asked. Gives the page they are in: a window of their own on the desktop. */
  settings(section?: string): Promise<Page>
  /** Close the settings with Escape and wait until their window, or their dialog, is gone. */
  closeSettings(): Promise<void>
  /** Close the app and start it again on the same vault (and, on the web, the same browser profile). */
  restart(): Promise<void>
}

export const test = base.extend<{ app: ToposApp }>({
  // Not the `browser` fixture: the Electron project must not need a browser download.
  app: async ({ playwright, browserName }, use, testInfo) => {
    const vault = await mkdtemp(join(tmpdir(), 'topos-e2e-'))
    for (const [path, content] of Object.entries(VAULT)) {
      await mkdir(dirname(join(vault, path)), { recursive: true })
      await writeFile(join(vault, path), content)
    }
    const desktop = testInfo.project.name === 'electron'
    let page: Page
    let host: Server.RunningHost | undefined
    let electronApp: ElectronApplication | undefined
    /** What stays on the machine; a test never touches the person's own. */
    const data = join(vault, '..', `${testInfo.testId}-data`)
    const browser = desktop ? undefined : await playwright[browserName].launch()
    // still pages: on a slow machine a press meant for a row lands where it was before it slid. The desktop
    // runs keep the motion, and a test about motion asks for it (`page.emulateMedia`)
    const context = await browser?.newContext({ reducedMotion: 'reduce' })

    const launch = async () => {
      if (desktop) {
        electronApp = await electron.launch({
          args: [join(repo, 'apps/desktop'), '--vault', vault, '--user-data-dir', data],
          env: { ...process.env, ...WINDOW_ENV },
        })
        page = await electronApp.firstWindow()
      } else {
        host ??= await startHost({ vault, data, port: 0, token: 'e2e-token', staticDir: join(repo, 'apps/client/dist') })
        page = await context!.newPage()
        await page.goto(host.signInUrl)
      }
      await page.waitForSelector('.topos-files')
    }
    await launch()

    const app: ToposApp = {
      get page() {
        return page
      },
      vault,
      data,
      kind: desktop ? 'desktop' : 'web',
      read: (path) => readFile(join(vault, path), 'utf8'),
      readBytes: async (path) => new Uint8Array(await readFile(join(vault, path))),
      write: async (path, content) => {
        await mkdir(dirname(join(vault, path)), { recursive: true })
        await writeFile(join(vault, path), content)
      },
      open: async (path, options) => {
        await page.locator('.topos-dock-tab[data-address="/"] button').click()
        // a row fading out is not the row, and one still sliding to its place is missed
        const row = page.locator(`.topos-files .topos-row:not([data-exiting])[data-path="${path}"]`)
        await row.waitFor()
        await page
          .locator('.topos-files')
          .evaluate((files) => Promise.allSettled(files.getAnimations({ subtree: true }).map((slide) => slide.finished)))
        // a middle click opens in a new tab
        await row.click({ button: options?.newTab ? 'middle' : 'left' })
        await expect(stagePane(page, path)).toBeVisible()
      },
      settings: async (section) => {
        const opened = () => (desktop ? settingsWindow(electronApp!) : page)
        await page.locator('.topos-settings-button').click()
        await expect.poll(() => opened() !== undefined).toBe(true)
        const settings = opened()!
        if (section) {
          await settings.locator(`.topos-settings-nav [data-section="${section.split('/')[0]}"]`).click()
          if (section.includes('/')) await settings.locator(`.topos-settings-tabs [data-value="${section}"]`).click()
          await expect(settings.locator(`.topos-settings-body[data-section="${section}"]`)).toBeVisible()
        }
        return settings
      },
      closeSettings: async () => {
        // a window may be gone before the key is up
        await (desktop ? settingsWindow(electronApp!) : page)?.keyboard.press('Escape').catch((error: Error) => {
          if (!/closed/.test(error.message)) throw error
        })
        if (desktop) await expect.poll(() => settingsWindow(electronApp!)).toBeUndefined()
        else await expect(page.locator('.topos-modal-page')).toHaveCount(0)
      },
      restart: async () => {
        if (desktop) {
          await electronApp!.close()
        } else {
          await page.close()
        }
        await launch()
      },
    }
    await use(app)

    if (desktop) await electronApp?.close()
    else await browser?.close()
    await host?.stop()
    await rm(vault, { recursive: true, force: true })
    await rm(data, { recursive: true, force: true })
  },
})

export { expect }

/** The page of the desktop app's settings window, while it is open. */
export const settingsWindow = (app: ElectronApplication) => app.windows().find((window) => window.url().includes('settings='))

/** The page of `address` shown in the stage, or the stage page in front when no address is given. */
export function stagePane(page: Page, address?: string) {
  return page.locator(`.topos-pane[data-area="stage"]${address === undefined ? '' : `[data-address="${address}"]`}:not([hidden])`)
}

/** The editor's content element of the stage page in front. */
export function editor(page: Page) {
  return stagePane(page).locator('.cm-content').first()
}

/** Put the caret at the end of the line containing `text`. */
export async function caretAfter(page: Page, text: string): Promise<void> {
  const line = editor(page).locator('.cm-line', { hasText: text }).first()
  await line.click()
  await page.keyboard.press('End')
}
