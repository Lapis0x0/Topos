import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Context } from '@topos/cordis'
import { dirname, joinVaultPath, renameTo, stem, useT } from '@topos/core/client'

/** Characters a note's name cannot have: they separate folders, or end the name inside a `[[link]]`. */
const FORBIDDEN = /[/\\#^[\]|]/

const allowed = (name: string) => !FORBIDDEN.test(name) && !name.startsWith('.')

export interface NoteTitleProps {
  ctx: Context
  path: string
  /** The page is for reading: the name shows, and stays. */
  readOnly?: boolean
  /** A new value focuses the title with its text selected, for naming a new note. */
  focusRequest?: number
  /** Save what is typed in the note, before the file moves. */
  flush(): Promise<void>
  /** Go on to the text. */
  onLeave(): void
  onHeight(height: number): void
}

/**
 * The note's name as its title. It is the file's name, not text in the file:
 * Enter or leaving it renames the file and updates the links to it, Escape
 * takes the change back. A name that cannot be used stays, with the reason.
 */
export function NoteTitle({ ctx, path, readOnly, focusRequest, flush, onLeave, onHeight }: NoteTitleProps) {
  const t = useT(ctx)
  const name = stem(path)
  const field = useRef<HTMLTextAreaElement>(null)
  /** What was typed and not yet applied; null when the title is just the name. */
  const draft = useRef<string | null>(null)
  const [text, setText] = useState(name)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (draft.current === null) setText(name)
  }, [name])

  // grows with its lines, which `rows` cannot do
  useLayoutEffect(() => {
    const element = field.current!
    // the width its height is for: the pane may change and change back before the observer tells
    let width = 0
    const fit = () => {
      width = element.clientWidth
      element.style.height = '0'
      element.style.height = `${element.scrollHeight}px`
      // with the reason a name cannot be used, which takes a line of its own
      onHeight(element.parentElement!.offsetHeight)
    }
    fit()
    const observer = new ResizeObserver(() => {
      if (element.clientWidth !== width) fit()
    })
    observer.observe(element)
    // the size of the text may have changed without the width
    window.addEventListener('resize', fit)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
    }
  }, [text, error, onHeight])

  useEffect(() => {
    if (focusRequest === undefined) return
    field.current!.focus()
    field.current!.select()
  }, [focusRequest])

  /** Whether another file has this name. One that only differs in case may be this very file. */
  const taken = (next: string) => {
    const to = joinVaultPath(dirname(path), `${next}.md`)
    return to.toLowerCase() !== path.toLowerCase() && ctx.vault.entry(to) !== undefined
  }

  const commit = async () => {
    const typed = draft.current
    if (typed === null) return
    const next = typed.trim()
    if (next === '' || next === name) {
      draft.current = null
      setText(name)
      setError(null)
      return
    }
    if (!allowed(next)) return setError(t('markdown.title.invalid'))
    if (taken(next)) return setError(t('markdown.title.exists', { name: next }))
    draft.current = null
    await flush()
    const result = await renameTo(ctx, path, `${next}.md`)
    if (result === 'done') return
    // still not applied: keep it, unless something newer was typed meanwhile
    draft.current ??= typed
    setError(t(result === 'exists' ? 'markdown.title.exists' : 'markdown.title.failed', { name: next }))
  }

  // a tab closed while its title is being typed keeps the title
  const latest = useRef(commit)
  useEffect(() => {
    latest.current = commit
  })
  useEffect(() => () => void latest.current(), [])

  return (
    <div className="topos-note-title">
      <textarea
        ref={field}
        data-page-title=""
        rows={1}
        readOnly={readOnly}
        spellCheck={false}
        aria-label={t('markdown.title.label')}
        aria-invalid={error !== null || undefined}
        value={text}
        onChange={(event) => {
          const value = event.target.value.replace(/\n/g, ' ')
          draft.current = value
          setText(value)
          setError(null)
        }}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            // a name that cannot be used is put right here; leaving applies one that can
            if (allowed(text.trim()) && !taken(text.trim())) onLeave()
            else void commit()
          } else if ((event.key === 'Home' || event.key === 'End') && !event.shiftKey) {
            // as in the text; macOS would scroll the page
            event.preventDefault()
            const at = event.key === 'Home' ? 0 : text.length
            event.currentTarget.setSelectionRange(at, at)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            draft.current = null
            setText(name)
            setError(null)
          } else if (event.key === 'ArrowDown' && event.currentTarget.selectionEnd === text.length) {
            event.preventDefault()
            onLeave()
          }
        }}
      />
      {error && (
        <p className="topos-note-title-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
