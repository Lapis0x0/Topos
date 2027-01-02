import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'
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
  session,
  shell,
  utilityProcess,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
  type UtilityProcess,
} from 'electron'
import { claimBuild, partsOf, watchBuilds, type Build } from './builds.ts'
import { hostArguments } from './host-arguments.ts'
import {
  entries,
  forget,
  readSettings,
  recordOpened,
  recordSummary,
  relocate,
  settingsUpdater,
  summarize,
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
 *
 * The installed app (scripts/app.mjs) runs builds kept outside its bundle.
 * When a new one arrives, the open vault's page picks the moment, and a host
 * and page of the new build take the old ones' place in the same window.
 */

// Built as CommonJS (Playwright's Electron driver needs a CommonJS main), so `__dirname` is this file's folder.
const here = __dirname
const ownDir = resolve(here, '../../..')
/** The client and host in use: those built with this file, until a newer build takes over. */
let parts = partsOf(ownDir)
/** Where the installed app's builds are; absent when run from the repository. */
const buildsDir = process.env.TOPOS_BUILDS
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

const updateSettings = settingsUpdater(settingsFile)

/** Change the vault list, save it, and tell the manager. */
async function update(change: (settings: DesktopSettings) => DesktopSettings): Promise<void> {
  await updateSettings(change)
  manager?.webContents.send('vaults:changed')
}

/** Count the notes of `vault` in the background and keep the summary for the manager's cards. */
async function remember(vault: string): Promise<void> {
  const summary = await summarize(vault)
  await update((settings) => recordSummary(settings, vault, summary))
}

/** Once set, no window opens: one that did would keep the app from ending. */
let quitting = false
/** Every host that runs, those still starting included. */
const hosts = new Set<UtilityProcess>()

interface Host {
  child: UtilityProcess
  url: string
  token: string
}

/** Tell the host which proxies the system has for an address (apps/server, `systemProxyFrom`). */
function answerAboutProxies(child: UtilityProcess): void {
  child.on('message', ({ type, id, url }: { type?: string; id?: number; url?: string }) => {
    if (type !== 'proxy' || !url) return
    const answer = (proxies: string) => child.postMessage({ type: 'proxy', id, proxies })
    session.defaultSession.resolveProxy(url).then(answer, () => answer(''))
  })
}

function startHost(vault: string, parts: ReturnType<typeof partsOf>): Promise<Host> {
  const token = randomBytes(32).toString('base64url')
  return new Promise((done, fail) => {
    const child = utilityProcess.fork(parts.server, hostArguments(vault, token, parts.client, app.getPath('userData')), {
      serviceName: 'Topos host',
      stdio: 'inherit',
    })
    hosts.add(child)
    child.once('exit', () => hosts.delete(child))
    answerAboutProxies(child)
    const timer = setTimeout(() => fail(new Error('the Topos host did not start in time')), 15_000)
    child.on('message', (message: { type?: string; url?: string }) => {
      if (message.type !== 'ready' || !message.url) return
      clearTimeout(timer)
      done({ child, url: message.url, token })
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
function keepInside(window: BrowserWindow, origin: () => string): void {
  window.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) void shell.openExternal(target)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith(origin())) event.preventDefault()
  })
}

const pageOf = ({ url, token }: Host) => `${url}/?token=${encodeURIComponent(token)}`

function openWindow(host: Host): BrowserWindow {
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
  keepInside(window, () => (current?.window === window ? current.host.url : host.url))
  void window.loadURL(pageOf(host))
  return window
}

interface OpenVault {
  vault: string
  host: Host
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
  // a window opened now needs no one to pick the moment for it
  if (waiting) parts = partsOf(join(buildsDir!, waiting.id))
  waiting = undefined
  if (quitting) return
  const started = await startHost(vault, parts)
  if (quitting) return void started.child.kill()
  dropPrepared()
  const window = openWindow(started)
  const previous = current
  current = { vault, host: started, window }
  window.on('closed', () => {
    if (current?.window !== window) return
    const { host } = current
    current = undefined
    host.child.kill()
    dropPrepared()
    void remember(vault)
  })
  if (previous) {
    previous.window.destroy()
    previous.host.child.kill()
    void remember(previous.vault)
  }
  manager?.close()
  void remember(vault)
}

/** A newer build than the one in the window. */
let waiting: Build | undefined
/** Its host, started and waiting for the page to say when. */
let prepared: { build: Build; vault: string; host: Host } | undefined
/** The desktop part itself changed: that takes a new start of the app. */
let restartNeeded = false

function dropPrepared(): void {
  prepared?.host.child.kill()
  prepared = undefined
}

async function followBuilds(root: string): Promise<void> {
  const own = basename(ownDir)
  const ownDesktop = await readFile(join(ownDir, 'build.json'), 'utf8').then(
    (text) => (JSON.parse(text) as Build).desktop,
    () => undefined,
  )
  await claimBuild(root, own)
  await watchBuilds(root, own, (build) => {
    waiting = build
    restartNeeded = ownDesktop !== undefined && build.desktop !== ownDesktop
    current?.window.webContents.send('update:ready', false)
  })
}

/** Start the new build's host beside the old one. False when there is nothing to change to, or it does not start. */
async function prepareUpdate(): Promise<boolean> {
  if (!waiting || !current) return false
  const { vault } = current
  if (prepared?.build === waiting && prepared.vault === vault) return true
  dropPrepared()
  const build = waiting
  try {
    const host = await startHost(vault, partsOf(join(buildsDir!, build.id)))
    if (current?.vault !== vault) {
      host.child.kill()
      return false
    }
    prepared = { build, vault, host }
    return true
  } catch (error) {
    // the old build goes on; the next one is tried when it comes
    console.error(`build ${build.id} did not start:`, error)
    if (waiting === build) waiting = undefined
    return false
  }
}

/** Put the prepared host and its page in the place of the old ones. The page has saved. */
async function applyUpdate(focus: boolean): Promise<void> {
  if (!prepared || !current || prepared.vault !== current.vault) return
  const { build, host } = prepared
  const old = current.host
  prepared = undefined
  parts = partsOf(join(buildsDir!, build.id))
  if (waiting === build) waiting = undefined
  current.host = host
  await current.window.loadURL(pageOf(host) + (focus ? '&focus=1' : ''))
  old.child.kill()
}

/** Reload the page in front, or change to the new build at once when one waits. */
function reload(): void {
  const window = BrowserWindow.getFocusedWindow()
  if (waiting && window && window === current?.window) window.webContents.send('update:ready', true)
  else window?.webContents.reload()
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
  keepInside(window, () => 'topos://app/')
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
    const file = resolve(parts.client, '.' + decodeURIComponent(new URL(request.url).pathname))
    if (!file.startsWith(parts.client + sep)) return new Response('Not found', { status: 404 })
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
    if (!quitting) dialog.showErrorBox('Topos', error instanceof Error ? error.message : String(error))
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
  // these come from the open vault's page alone
  const fromVault = (event: IpcMainInvokeEvent) => event.sender === current?.window.webContents
  ipcMain.handle('update:state', () => ({ waiting: waiting !== undefined, restartNeeded }))
  ipcMain.handle('update:prepare', (event) => fromVault(event) && prepareUpdate())
  // not awaited: the page that asked goes away with its answer
  ipcMain.handle('update:apply', (event, focus) => {
    if (fromVault(event)) void applyUpdate(focus === true)
  })
  ipcMain.handle('app:restart', (event) => {
    if (!fromVault(event)) return
    app.relaunch()
    app.quit()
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
          { label: say('Reload', '重新载入'), accelerator: 'CmdOrCtrl+R', click: reload },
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
app.on('before-quit', () => (quitting = true))
app.on('will-quit', () => hosts.forEach((host) => host.kill()))

async function main(): Promise<void> {
  await app.whenReady()
  // run from source, the app is Electron's own bundle: without these it carries Electron's icon and name
  if (!hidden && !app.isPackaged) app.dock?.setIcon(icon)
  app.setAboutPanelOptions({ applicationName: 'Topos', applicationVersion: app.getVersion(), iconPath: icon })
  serveClient()
  handleRequests()
  setMenu()
  if (buildsDir) await followBuilds(buildsDir)
  // `--vault` opens that one; else the last one opened, if it is still there; else the manager asks
  const asked = typeof values.vault === 'string' ? resolve(values.vault) : undefined
  const { vault: last, scheme } = await readSettings(settingsFile())
  nativeTheme.themeSource = scheme ?? 'system'
  const start = asked ?? (last && existsSync(last) ? last : undefined)
  if (!start) return showManager()
  try {
    await openVault(start)
  } catch (error) {
    if (quitting) return
    dialog.showErrorBox('Topos', error instanceof Error ? error.message : String(error))
    if (asked) app.quit()
    else showManager()
  }
}

void main()
