export type ClaudePluginCliResult<T> = { ok: true; data: T } | { ok: false; error: string }

export type ClaudePluginScope = 'user' | 'project' | 'local'

export type ClaudeInstalledPlugin = {
  id: string
  version: string
  scope: string
  enabled: boolean
  installPath: string
  installedAt: string
  lastUpdated: string
}

export type ClaudeAvailablePlugin = {
  pluginId: string
  name: string
  description?: string
  marketplaceName: string
  /**
   * The CLI reports either a string (e.g. a marketplace URL) or a structured
   * object here depending on the marketplace source type. Nothing in this
   * module or its UI consumes the details, so it is kept opaque.
   */
  source: unknown
  installCount?: number
}

export type ClaudePluginList = {
  installed: ClaudeInstalledPlugin[]
  available: ClaudeAvailablePlugin[]
}

/** One thing to do with a plugin, as `claude plugin <action>` does it. */
export type ClaudePluginChange = {
  action: 'enable' | 'disable' | 'install' | 'uninstall'
  id: string
  scope: ClaudePluginScope
}
