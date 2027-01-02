import { homedir } from 'node:os'
import { join } from 'node:path'

/** The machine's folder for what is too large for a vault and can be downloaded again. */
export function dataDir(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string {
  if (env.TOPOS_DATA_DIR) return env.TOPOS_DATA_DIR
  if (platform === 'darwin') return join(homedir(), 'Library/Application Support/Topos')
  if (platform === 'win32') return join(env.LOCALAPPDATA ?? join(homedir(), 'AppData/Local'), 'Topos')
  return join(env.XDG_DATA_HOME ?? join(homedir(), '.local/share'), 'topos')
}
