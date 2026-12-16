import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { BrowserWindow, app, dialog, shell, utilityProcess, type UtilityProcess } from 'electron'
import { readSettings, recordOpened, recordSummary, summarize, writeSettings } from './vaults.ts'

/**
 * The desktop app is a local deployment of the web version: it starts the
 * same host (apps/server) in a utility process, bound to 127.0.0.1 on a free
 * port with a fresh random token, and points a window at it. The window has
 * no Node access; everything it does goes through the same RPC as the web.
 */

// Built as CommonJS (Playwright's Electron driver needs a CommonJS main), so `__dirname` is this file's folder.
const here = __dirname
const serverEntry = resolve(here, '../../server/dist/main.mjs')
const clientDir = resolve(here, '../../client/dist')

const { values } = parseArgs({
  args: process.argv.slice(app.isPackaged ? 1 : 2),
  options: {
    vault: { type: 'string' },
    'user-data-dir': { type: 'string' },
  },
  strict: false,
})

if (typeof values['user-data-dir'] === 'string') app.setPath('userData', resolve(values['user-data-dir']))

const settingsFile = () => join(app.getPath('userData'), 'topos-desktop.json')

/** Count the notes of `vault` in the background and keep the summary for the vault manager. */
async function remember(vault: string): Promise<void> {
  const summary = await summarize(vault)
  await writeSettings(settingsFile(), recordSummary(await readSettings(settingsFile()), vault, summary))
}

/** The vault to open: `--vault`, else the last one opened, else ask. */
async function chooseVault(): Promise<string | null> {
  if (typeof values.vault === 'string') return resolve(values.vault)
  const last = (await readSettings(settingsFile())).vault
  if (last && existsSync(last)) return last
  const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
  return result.canceled ? null : (result.filePaths[0] ?? null)
}

function startHost(vault: string, token: string): Promise<{ child: UtilityProcess; url: string }> {
  return new Promise((done, fail) => {
    const child = utilityProcess.fork(serverEntry, ['--vault', vault, '--port', '0', '--token', token, '--static', clientDir], {
      serviceName: 'Topos host',
      stdio: 'inherit',
    })
    const timer = setTimeout(() => fail(new Error('the Topos host did not start in time')), 15_000)
    child.on('message', (message: { type?: string; url?: string }) => {
      if (message.type !== 'ready' || !message.url) return
      clearTimeout(timer)
      done({ child, url: message.url })
    })
    child.once('exit', (code) => {
      clearTimeout(timer)
      fail(new Error(`the Topos host exited with code ${code}`))
    })
  })
}

function openWindow(url: string, token: string): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    show: process.env.TOPOS_HIDE_WINDOW !== '1',
    title: 'Topos',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  // Web links open in the system browser; the window itself never leaves the host.
  window.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) void shell.openExternal(target)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith(url)) event.preventDefault()
  })
  void window.loadURL(`${url}/?token=${encodeURIComponent(token)}`)
  return window
}

let host: UtilityProcess | undefined

app.on('window-all-closed', () => app.quit())
app.on('will-quit', () => host?.kill())

async function main(): Promise<void> {
  await app.whenReady()
  const vault = await chooseVault()
  if (!vault) {
    app.quit()
    return
  }
  await mkdir(vault, { recursive: true })
  await writeSettings(settingsFile(), recordOpened(await readSettings(settingsFile()), vault, new Date()))
  const token = randomBytes(32).toString('base64url')
  try {
    const started = await startHost(vault, token)
    host = started.child
    openWindow(started.url, token)
    void remember(vault)
  } catch (error) {
    dialog.showErrorBox('Topos', error instanceof Error ? error.message : String(error))
    app.quit()
  }
}

void main()
