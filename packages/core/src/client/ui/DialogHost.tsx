import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Context } from '@topos/cordis'
import type { OpenDialog, PickerOptions } from '../dialogs.ts'
import { useObservable, useT } from './hooks.ts'

function Prompt({ ctx, dialog }: { ctx: Context; dialog: Extract<OpenDialog, { kind: 'prompt' }> }) {
  const t = useT(ctx)
  const [value, setValue] = useState(dialog.options.value ?? '')
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const el = input.current!
    el.focus()
    const [start, end] = dialog.options.selection ?? [0, el.value.length]
    el.setSelectionRange(start, end)
  }, [dialog])
  return (
    <form
      className="topos-dialog"
      role="dialog"
      aria-labelledby="topos-dialog-title"
      onSubmit={(event) => {
        event.preventDefault()
        dialog.done(value.trim() === '' ? null : value)
      }}
    >
      <h2 id="topos-dialog-title" className="topos-dialog-title">
        {dialog.options.title}
      </h2>
      <input ref={input} className="topos-dialog-input" value={value} onChange={(event) => setValue(event.target.value)} />
      <div className="topos-dialog-buttons">
        <button type="button" onClick={() => ctx.dialogs.close()}>
          {t('core.dialog.cancel')}
        </button>
        <button type="submit" className="topos-primary">
          {dialog.options.confirmLabel ?? t('core.dialog.ok')}
        </button>
      </div>
    </form>
  )
}

function Confirm({ ctx, dialog }: { ctx: Context; dialog: Extract<OpenDialog, { kind: 'confirm' }> }) {
  const t = useT(ctx)
  const ok = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => ok.current?.focus(), [dialog])
  return (
    <div className="topos-dialog" role="alertdialog" aria-labelledby="topos-dialog-title">
      <h2 id="topos-dialog-title" className="topos-dialog-title">
        {dialog.options.title}
      </h2>
      {dialog.options.message && <p className="topos-dialog-message">{dialog.options.message}</p>}
      <div className="topos-dialog-buttons">
        <button type="button" onClick={() => dialog.done(false)}>
          {t('core.dialog.cancel')}
        </button>
        <button
          ref={ok}
          type="button"
          className={dialog.options.danger ? 'topos-danger' : 'topos-primary'}
          onClick={() => dialog.done(true)}
        >
          {dialog.options.confirmLabel ?? t('core.dialog.ok')}
        </button>
      </div>
    </div>
  )
}

function Menu({ dialog }: { dialog: Extract<OpenDialog, { kind: 'menu' }> }) {
  const first = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => first.current?.focus(), [dialog])
  return (
    <div className="topos-menu" role="menu" style={{ left: dialog.x, top: dialog.y }}>
      {dialog.items.map((item, i) => (
        <button
          key={item.label}
          ref={i === 0 ? first : undefined}
          type="button"
          role="menuitem"
          className={item.danger ? 'topos-menu-item topos-danger-text' : 'topos-menu-item'}
          onClick={() => {
            dialog.done()
            void item.run()
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

function Picker({ dialog }: { dialog: { options: PickerOptions; done(): void } }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const items = useMemo(() => dialog.options.items(query), [dialog, query])
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => input.current?.focus(), [dialog])
  const choose = (i: number) => {
    const item = items[i]
    if (!item) return
    dialog.done()
    dialog.options.choose(item)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') setIndex((i) => Math.min(i + 1, items.length - 1))
    else if (event.key === 'ArrowUp') setIndex((i) => Math.max(i - 1, 0))
    else if (event.key === 'Enter') choose(index)
    else return
    event.preventDefault()
  }
  return (
    <div className="topos-picker" role="dialog">
      <input
        ref={input}
        className="topos-picker-input"
        placeholder={dialog.options.placeholder}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setIndex(0)
        }}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded="true"
        aria-controls="topos-picker-list"
      />
      <ul id="topos-picker-list" className="topos-picker-list" role="listbox">
        {items.slice(0, 50).map((item, i) => (
          <li key={item.id} role="option" aria-selected={i === index}>
            <button
              type="button"
              className="topos-picker-item"
              data-selected={i === index}
              onMouseEnter={() => setIndex(i)}
              onClick={() => choose(i)}
            >
              <span className="topos-picker-label">{item.label}</span>
              {item.detail && <span className="topos-picker-detail">{item.detail}</span>}
              {item.hint && <kbd className="topos-picker-hint">{item.hint}</kbd>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Renders the open dialog over the app; Escape or a click outside closes it. */
export function DialogHost({ ctx }: { ctx: Context }) {
  const dialog = useObservable(ctx.dialogs.current)
  useEffect(() => {
    if (!dialog) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      ctx.dialogs.close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [ctx, dialog])
  if (!dialog) return null
  let content: ReactNode
  switch (dialog.kind) {
    case 'prompt':
      content = <Prompt ctx={ctx} dialog={dialog} />
      break
    case 'confirm':
      content = <Confirm ctx={ctx} dialog={dialog} />
      break
    case 'menu':
      content = <Menu dialog={dialog} />
      break
    case 'picker':
      content = <Picker dialog={dialog} />
      break
    case 'custom':
      content = (
        <div className="topos-dialog topos-dialog-wide" role="dialog" aria-labelledby="topos-dialog-title">
          <h2 id="topos-dialog-title" className="topos-dialog-title">
            {dialog.title}
          </h2>
          {dialog.render() as ReactNode}
        </div>
      )
      break
  }
  return (
    <div
      className={dialog.kind === 'menu' ? 'topos-overlay topos-overlay-clear' : 'topos-overlay'}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) ctx.dialogs.close()
      }}
    >
      {content}
    </div>
  )
}
