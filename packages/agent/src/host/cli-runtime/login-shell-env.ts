import { shellEnv } from 'shell-env'

/**
 * A desktop app inherits a minimal environment — on macOS the PATH is often
 * just `/usr/bin:/bin:/usr/sbin:/sbin` — so looking for a CLI needs what the
 * person's login shell sets up (nvm, homebrew, pnpm and the like).
 */
export const loadLoginShellEnvironment = async (): Promise<Record<string, string | undefined>> => {
  try {
    return { ...process.env, ...(await shellEnv()) }
  } catch {
    return { ...process.env }
  }
}
