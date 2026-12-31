import { createContext, useContext } from 'react'
import type { App } from '../platform/app.ts'

const AppContext = createContext<App | null>(null)

export const AppProvider = AppContext.Provider

export function useApp(): App {
  const app = useContext(AppContext)
  if (!app) throw new Error('useApp must be used within an AppProvider')
  return app
}
