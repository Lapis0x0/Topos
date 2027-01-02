import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { DesktopBridge } from '../../../packages/core/src/shared/desktop.ts'

/**
 * Given to every window as `window.toposDesktop`. Each call is a message to
 * the main process, which decides what the window may do: a vault's window
 * and its settings' may only open the vault manager and each other, set the
 * scheme and change to a new build.
 */

const argument = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? ''

const call =
  <A extends unknown[], R>(channel: string) =>
  (...args: A) =>
    ipcRenderer.invoke(channel, ...args) as Promise<R>

const on =
  <A extends unknown[]>(channel: string) =>
  (listener: (...args: A) => void) => {
    const handler = (_: unknown, ...args: unknown[]) => listener(...(args as A))
    ipcRenderer.on(channel, handler)
    return () => void ipcRenderer.off(channel, handler)
  }

const bridge: DesktopBridge = {
  settings: {
    open: call('settings:open'),
    ready: call('settings:ready'),
    close: call('settings:close'),
    openInVault: call('settings:open-in-vault'),
    onShow: on('settings:show'),
    onLeave: (listener) =>
      on<['close' | 'update']>('settings:leave')((reason) => {
        void listener(reason).then(
          (ok) => ipcRenderer.send('settings:left', ok),
          () => ipcRenderer.send('settings:left', false),
        )
      }),
    onOpen: on('vault:open'),
    vault: call('settings:vault'),
    revealVault: call('settings:reveal-vault'),
    updateNow: call('update:now'),
  },
  platform: process.platform as DesktopBridge['platform'],
  version: argument('topos-version'),
  openManager: call('manager:open'),
  setScheme: call('scheme:set'),
  updateState: call('update:state'),
  prepareUpdate: call('update:prepare'),
  applyUpdate: call('update:apply'),
  restart: call('app:restart'),
  onUpdate: on('update:ready'),
  vaults: call('vaults:list'),
  open: call('vaults:open'),
  create: call('vaults:create'),
  chooseFolder: call('vaults:choose'),
  reveal: call('vaults:reveal'),
  copyPath: call('vaults:copy-path'),
  trash: call('vaults:trash'),
  forget: call('vaults:forget'),
  relocate: call('vaults:relocate'),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onChange: on('vaults:changed'),
}

contextBridge.exposeInMainWorld('toposDesktop', bridge)
