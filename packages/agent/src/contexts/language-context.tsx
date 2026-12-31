import { createContext, useContext } from 'react'

export type Translate = (keyPath: string, fallback?: string) => string

export interface LanguageContextType {
  language: 'en' | 'zh'
  t: Translate
}

const LanguageContext = createContext<LanguageContextType | null>(null)

export const LanguageProvider = LanguageContext.Provider

export function useLanguage(): LanguageContextType {
  const context = useContext(LanguageContext)
  if (!context) throw new Error('useLanguage must be used within a LanguageProvider')
  return context
}
