import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import {
  BrowserWindow,
  Menu,
  app,
  clipboard,
  dialog,
  ipcMain,
  nativeTheme,
  net,
  protocol,
  shell,
  utilityProcess,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
  type UtilityProcess,
} from 'electron'
import { hostArguments } from './host-arguments.ts'
import {
  entries,
  forget,
  readSettings,
  recordOpened,
  recordSummary,
  relocate,
  summarize,
  writeSettings,
  type DesktopSettings,
} from './vaults.ts'

/**
 * The desktop app is a local deployment of the web version: it starts the
 * same host (apps/server) in a utility process, bound to 127.0.0.1 on a free
 * port with a fresh random token, and points a window at it. The window has
 * no Node access; everything it does goes through the same RPC as the web.
 *
 * One vault is open at a time. Without one to open at start, the vault
 * manager shows: a small window of its own, a page of the built client served
 * over `topos://app/`, with no host behind it.
 */

// Built as CommonJS (Playwright's Electron driver needs a CommonJS main), so `__dirname` is this file's folder.
const here = __dirname
const serverEntry = resolve(here, '../../server/dist/main.mjs')
const clientDir = resolve(here, '../../client/dist')
const preload = resolve(here, 'preload.cjs')
const icon = resolve(here, '../assets/icon.png')
const hidden = process.env.TOPOS_HIDE_WINDOW === '1'
// the tests start the app many times over: no window, and no icon coming and going in the Dock either
if (hidden && process.platform === 'darwin') app.setActivationPolicy('accessory')

const { values } = parseArgs({
  args: process.argv.slice(app.isPackaged ? 1 : 2),
  options: {
    vault: { type: 'string' },
    'user-data-dir': { type: 'string' },
  },
  strict: false,
})

if (typeof values['user-data-dir'] === 'string') app.setPath('userData', resolve(values['user-data-dir']))

// before ready: the manager's page loads from topos://app/, a secure origin like a web page's
protocol.registerSchemesAsPrivileged([{ scheme: 'topos', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

const settingsFile = () => join(app.getPath('userData'), 'topos-desktop.json')

/** Change the vault list, save it, and tell the manager. */
async function update(change: (settings: DesktopSettings) => DesktopSettings): Promise<void> {
  await writeSettings(settingsFile(), change(await readSettings(settingsFile())))
  manager?.webContents.send('vaults:changed')
}

/** Count the notes of `vault` in the background and keep the summary for the manager's cards. */
async function remember(vault: string): Promise<void> {
  const summary = await summarize(vault)
  await update((settings) => recordSummary(settings, vault, summary))
}

function startHost(vault: string, token: string): Promise<{ child: UtilityProcess; url: string }> {
  return new Promise((done, fail) => {
    const child = utilityProcess.fork(serverEntry, hostArguments(vault, token, clientDir), {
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

const webPreferences = {
  preload,
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  additionalArguments: [`--topos-version=${app.getVersion()}`],
}

/** Web links open in the system browser; a window never leaves the pages it was given. */
function keepInside(window: BrowserWindow, origin: string): void {
  window.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) void shell.openExternal(target)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith(origin)) event.preventDefault()
  })
}

function openWindow(url: string, token: string): BrowserWindow {
  const mac = process.platform === 'darwin'
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    show: !hidden,
    title: 'Topos',
    icon,
    // the page draws up to the top edge and leaves room for the window buttons
    titleBarStyle: mac ? 'hiddenInset' : 'default',
    ...(mac ? { trafficLightPosition: { x: 16, y: 14 } } : {}),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141312' : '#f4f2ee',
    webPreferences,
  })
  keepInside(window, url)
  void window.loadURL(`${url}/?token=${encodeURIComponent(token)}`)
  return window
}

interface OpenVault {
  vault: string
  host: UtilityProcess
  window: BrowserWindow
}

let current: OpenVault | undefined
let manager: BrowserWindow | undefined

/**
 * Open `vault` in place of the one open now: its host and window first, then
 * the old ones close, then the manager. A window is open throughout, so the
 * app does not quit on the way.
 */
async function openVault(vault: string): Promise<void> {
  if (current?.vault === vault) {
    current.window.focus()
    manager?.close()
    return
  }
  await mkdir(vault, { recursive: true })
  await update((settings) => recordOpened(settings, vault, new Date()))
  const token = randomBytes(32).toString('base64url')
  const started = await startHost(vault, token)
  const window = openWindow(started.url, token)
  const previous = current
  current = { vault, host: started.child, window }
  window.on('closed', () => {
    if (current?.window !== window) return
    current = undefined
    started.child.kill()
    void remember(vault)
  })
  if (previous) {
    previous.window.destroy()
    previous.host.kill()
    void remember(previous.vault)
  }
  manager?.close()
  void remember(vault)
}

function showManager(): void {
  if (manager) return manager.focus()
  const mac = process.platform === 'darwin'
  const window = new BrowserWindow({
    width: 640,
    height: 580,
    minWidth: 640,
    maxWidth: 640,
    minHeight: 480,
    show: false,
    title: 'Topos',
    icon,
    titleBarStyle: mac ? 'hiddenInset' : 'default',
    ...(mac ? { trafficLightPosition: { x: 16, y: 16 } } : {}),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1b19' : '#ffffff',
    webPreferences,
  })
  manager = window
  window.once('ready-to-show', () => {
    if (!hidden) window.show()
  })
  window.on('closed', () => {
    if (manager === window) manager = undefined
  })
  keepInside(window, 'topos://app/')
  // it has no tabs for the key to close
  window.webContents.on('before-input-event', (event, input) => {
    const mod = mac ? input.meta : input.control
    if (input.type !== 'keyDown' || !mod || input.shift || input.key.toLowerCase() !== 'w') return
    event.preventDefault()
    window.close()
  })
  void window.loadURL('topos://app/launcher.html')
}

/** The manager's page and its assets, from the built client; nothing outside that folder. */
function serveClient(): void {
  protocol.handle('topos', (request) => {
    const file = resolve(clientDir, '.' + decodeURIComponent(new URL(request.url).pathname))
    if (!file.startsWith(clientDir + sep)) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })
}

/** A vault on the list: the manager can only act on those. */
async function known(path: unknown): Promise<string> {
  const settings = await readSettings(settingsFile())
  if (typeof path !== 'string' || !settings.vaults?.some((vault) => vault.path === path)) throw new Error('not a known vault')
  return path
}

async function ask(title?: string): Promise<string | null> {
  const options = { title, properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'> }
  const result = manager ? await dialog.showOpenDialog(manager, options) : await dialog.showOpenDialog(options)
  return result.canceled ? null : (result.filePaths[0] ?? null)
}

/** Opening failed: say why in a dialog, and keep the manager so another can be tried. */
async function reporting(run: () => Promise<void>): Promise<void> {
  try {
    await run()
  } catch (error) {
    dialog.showErrorBox('Topos', error instanceof Error ? error.message : String(error))
  }
}

function handleRequests(): void {
  const fromManager = (event: IpcMainInvokeEvent) => manager !== undefined && event.sender === manager.webContents
  // everything but opening the manager is for the manager's window only
  const handle = (channel: string, run: (...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (event, ...args) => {
      if (!fromManager(event)) throw new Error(`${channel} is for the vault manager`)
      return run(...args)
    })
  ipcMain.handle('manager:open', () => showManager())
  ipcMain.handle('scheme:set', async (event, asked: unknown) => {
    // only the open vault's window: the manager has no choice of its own
    if (event.sender !== current?.window.webContents) return
    const scheme = asked === 'light' || asked === 'dark' ? asked : undefined
    nativeTheme.themeSource = scheme ?? 'system'
    await update((settings) => (settings.scheme === scheme ? settings : { ...settings, scheme }))
  })
  handle('vaults:list', async () => ({
    vaults: entries(await readSettings(settingsFile())),
    current: current?.vault,
    defaultParent: app.getPath('documents'),
    home: app.getPath('home'),
  }))
  handle('vaults:open', (path) => reporting(() => openVault(resolve(String(path)))))
  handle('vaults:create', (name, parent) =>
    reporting(async () => {
      const clean = String(name).trim()
      if (!clean || /[\\/]/.test(clean)) throw new Error('A vault name cannot be empty or hold a slash.')
      await openVault(join(resolve(String(parent)), clean))
    }),
  )
  handle('vaults:choose', () => ask())
  handle('vaults:reveal', async (path) => shell.showItemInFolder(await known(path)))
  handle('vaults:copy-path', async (path) => clipboard.writeText(await known(path)))
  handle('vaults:trash', async (path) => {
    const vault = await known(path)
    if (vault === current?.vault) throw new Error('the open vault cannot be deleted')
    await shell.trashItem(vault)
    await update((settings) => forget(settings, vault))
  })
  handle('vaults:forget', async (path) => {
    const vault = await known(path)
    await update((settings) => forget(settings, vault))
  })
  handle('vaults:relocate', async (path) => {
    const vault = await known(path)
    const to = await ask()
    if (to) await update((settings) => relocate(settings, vault, to))
  })
}

/**
 * The application menu. The keys of the app's own actions are left to the
 * page: closing a tab is ⌘W there, so closing the window is ⇧⌘W here.
 */
function setMenu(): void {
  const zh = app.getLocale().startsWith('zh')
  const say = (en: string, cn: string) => (zh ? cn : en)
  const mac = process.platform === 'darwin'
  const separator = { type: 'separator' } as const
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac
        ? [
            {
              label: 'Topos',
              submenu: [
                { role: 'about', label: say('About Topos', '关于 Topos') },
                separator,
                { role: 'hide', label: say('Hide Topos', '隐藏 Topos') },
                { role: 'hideOthers', label: say('Hide Others', '隐藏其他') },
                { role: 'unhide', label: say('Show All', '全部显示') },
                separator,
                { role: 'quit', label: say('Quit Topos', '退出 Topos') },
              ],
            } satisfies MenuItemConstructorOptions,
          ]
        : []),
      {
        label: say('File', '文件'),
        submenu: [
          { label: say('Open Another Vault…', '打开其他库…'), click: () => showManager() },
          separator,
          { role: 'close', label: say('Close Window', '关闭窗口'), accelerator: 'Shift+CmdOrCtrl+W' },
          ...(mac ? [] : [{ role: 'quit', label: say('Quit', '退出') } satisfies MenuItemConstructorOptions]),
        ],
      },
      {
        label: say('Edit', '编辑'),
        submenu: [
          { role: 'undo', label: say('Undo', '撤销') },
          { role: 'redo', label: say('Redo', '重做') },
          separator,
          { role: 'cut', label: say('Cut', '剪切') },
          { role: 'copy', label: say('Copy', '复制') },
          { role: 'paste', label: say('Paste', '粘贴') },
          { role: 'pasteAndMatchStyle', label: say('Paste as Plain Text', '粘贴为纯文本') },
          { role: 'selectAll', label: say('Select All', '全选') },
        ],
      },
      {
        label: say('View', '显示'),
        submenu: [
          { role: 'reload', label: say('Reload', '重新载入') },
          { role: 'toggleDevTools', label: say('Developer Tools', '开发者工具') },
          separator,
          { role: 'resetZoom', label: say('Actual Size', '实际大小') },
          { role: 'zoomIn', label: say('Zoom In', '放大') },
          { role: 'zoomOut', label: say('Zoom Out', '缩小') },
          separator,
          { role: 'togglefullscreen', label: say('Full Screen', '全屏') },
        ],
      },
      {
        label: say('Window', '窗口'),
        submenu: [
          { role: 'minimize', label: say('Minimize', '最小化') },
          { role: 'zoom', label: say('Zoom', '缩放') },
        ],
      },
    ]),
  )
}

app.on('window-all-closed', () => app.quit())
app.on('will-quit', () => current?.host.kill())

async function main(): Promise<void> {
  await app.whenReady()
  // run from source, the app is Electron's own bundle: without these it carries Electron's icon and name
  if (!hidden) app.dock?.setIcon(icon)
  app.setAboutPanelOptions({ applicationName: 'Topos', applicationVersion: app.getVersion(), iconPath: icon })
  serveClient()
  handleRequests()
  setMenu()
  // `--vault` opens that one; else the last one opened, if it is still there; else the manager asks
  const asked = typeof values.vault === 'string' ? resolve(values.vault) : undefined
  const { vault: last, scheme } = await readSettings(settingsFile())
  nativeTheme.themeSource = scheme ?? 'system'
  const start = asked ?? (last && existsSync(last) ? last : undefined)
  if (!start) return showManager()
  try {
    await openVault(start)
  } catch (error) {
    dialog.showErrorBox('Topos', error instanceof Error ? error.message : String(error))
    if (asked) app.quit()
    else showManager()
  }
}

void main()
