import { homedir } from 'node:os'
import { join } from 'node:path'

/** The person's own folder for the data of Topos on this system; on a Mac, the one the desktop app uses. */
export function defaultDataDir(): string {
  if (process.platform === 'darwin') return join(homedir(), 'Library/Application Support/Topos')
  if (process.platform === 'win32') return join(process.env.APPDATA ?? join(homedir(), 'AppData/Roaming'), 'Topos')
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'topos')
}
