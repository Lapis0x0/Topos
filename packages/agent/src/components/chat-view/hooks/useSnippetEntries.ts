import { useEffect, useState } from 'react'
import { useApp } from '../../../contexts/app-context.tsx'
import { SNIPPETS_PATH, loadSnippetEntries, type SnippetEntry } from '../../../core/snippets/snippets.ts'

/** The person's snippets, read again when their note changes. */
export function useSnippetEntries(): SnippetEntry[] {
  const app = useApp()
  const [entries, setEntries] = useState<SnippetEntry[]>([])
  useEffect(() => {
    let latest = 0
    const refresh = () => {
      const request = ++latest
      loadSnippetEntries(app).then(
        (loaded) => request === latest && setEntries(loaded),
        (error: unknown) => {
          if (request !== latest) return
          console.error('Failed to load snippets', error)
          setEntries([])
        },
      )
    }
    refresh()
    const stop = app.vault.onChange((paths) => paths.includes(SNIPPETS_PATH) && refresh())
    return () => {
      latest = -1
      stop()
    }
  }, [app])
  return entries
}
