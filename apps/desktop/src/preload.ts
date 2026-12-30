import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { DesktopBridge } from '../../../packages/core/src/shared/desktop.ts'

/**
 * Given to every window as `window.toposDesktop`. Each call is a message to
 * the main process, which decides what the window may do: a vault's window
 * may only open the vault manager, set the scheme and change to a new build.
 */

const argument = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? ''

const call =
  <A extends unknown[], R>(channel: string) =>
  (...args: A) =>
    ipcRenderer.invoke(channel, ...args) as Promise<R>

const bridge: DesktopBridge = {
  platform: process.platform as DesktopBridge['platform'],
  version: argument('topos-version'),
  openManager: call('manager:open'),
  setScheme: call('scheme:set'),
  updateState: call('update:state'),
  prepareUpdate: call('update:prepare'),
  applyUpdate: call('update:apply'),
  restart: call('app:restart'),
  onUpdate: (listener) => {
    const handler = (_: unknown, now: boolean) => listener(now)
    ipcRenderer.on('update:ready', handler)
    return () => ipcRenderer.off('update:ready', handler)
  },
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
  onChange: (listener) => {
    const handler = () => listener()
    ipcRenderer.on('vaults:changed', handler)
    return () => ipcRenderer.off('vaults:changed', handler)
  },
}

contextBridge.exposeInMainWorld('toposDesktop', bridge)
