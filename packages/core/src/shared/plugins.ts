/** The vault configuration namespace of the plugin switches: `{ enabled: { [id]: boolean } }`. */
export const PLUGINS_CONFIG = 'plugins'

/** What the host and the clients know a switchable plugin by: each loads its own side of it. */
export interface PluginSwitch {
  id: string
  /** Whether it is on in a vault that has never switched it. Default true. */
  enabledByDefault?: boolean
}

/** Whether a plugin is switched on, by the values of the `plugins` configuration. */
export function isPluginEnabled(values: unknown, { id, enabledByDefault = true }: PluginSwitch): boolean {
  const { enabled } = (values ?? {}) as { enabled?: Record<string, unknown> }
  const chosen = enabled?.[id]
  return typeof chosen === 'boolean' ? chosen : enabledByDefault
}
