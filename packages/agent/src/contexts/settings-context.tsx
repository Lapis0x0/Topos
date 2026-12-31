import { createContext, useContext } from 'react'
import type { ChatSettings } from '../settings/settings.ts'

export interface SettingsContextType {
  settings: ChatSettings
  updateSettings(updater: (current: ChatSettings) => ChatSettings): Promise<void>
}

const SettingsContext = createContext<SettingsContextType | null>(null)

export const SettingsProvider = SettingsContext.Provider

export function useSettings(): SettingsContextType {
  const settings = useContext(SettingsContext)
  if (!settings) throw new Error('useSettings must be used within a SettingsProvider')
  return settings
}
