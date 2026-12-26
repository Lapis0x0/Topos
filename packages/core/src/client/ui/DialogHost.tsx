import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent } from 'react'
import type { Context } from '@topos/cordis'
import { Button, Dialog, Row, TextField } from '@topos/ui'
import type { OpenDialog, PickerOptions } from '../dialogs.ts'
import { useObservable, useT } from './hooks.ts'

function Prompt({ ctx, dialog }: { ctx: Context; dialog: Extract<OpenDialog, { kind: 'prompt' }> }) {
  const t = useT(ctx)
  const [value, setValue] = useState(dialog.options.value ?? '')
  const field = useRef<HTMLFormElement>(null)
  useLayoutEffect(() => {
    const input = field.current!.querySelector('input')!
    input.focus()
    const [start, end] = dialog.options.selection ?? [0, input.value.length]
    input.setSelectionRange(start, end)
  }, [dialog])
  const submit = () => dialog.done(value.trim() === '' ? null : value)
  return (
    <Dialog
      title={dialog.options.title}
      onClose={() => ctx.dialogs.close()}
      actions={
        <>
          <Button onClick={() => ctx.dialogs.close()}>{t('core.dialog.cancel')}</Button>
          <Button variant="primary" onClick={submit}>
            {dialog.options.confirmLabel ?? t('core.dialog.ok')}
          </Button>
        </>
      }
    >
      <form
        ref={field}
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <TextField label={dialog.options.title} showLabel={false} value={value} onChange={setValue} />
      </form>
    </Dialog>
  )
}

function Confirm({ ctx, dialog }: { ctx: Context; dialog: Extract<OpenDialog, { kind: 'confirm' }> }) {
  const t = useT(ctx)
  const ok = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => ok.current?.querySelector('button')?.focus(), [dialog])
  return (
    <Dialog
      title={dialog.options.title}
      onClose={() => dialog.done(false)}
      actions={
        <>
          <Button onClick={() => dialog.done(false)}>{t('core.dialog.cancel')}</Button>
          <span ref={ok} className="topos-dialog-default">
            <Button variant={dialog.options.danger ? 'danger' : 'primary'} onClick={() => dialog.done(true)}>
              {dialog.options.confirmLabel ?? t('core.dialog.ok')}
            </Button>
          </span>
        </>
      }
    >
      {dialog.options.message}
    </Dialog>
  )
}

/**
 * The command palette and the quick switcher: a query field over a list of
 * rows. Arrow keys move, Enter chooses, Escape or a click outside closes.
 */
function Palette({ ctx, dialog }: { ctx: Context; dialog: { options: PickerOptions; done(): void } }) {
  const t = useT(ctx)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [version, refresh] = useReducer((n: number) => n + 1, 0)
  useEffect(() => dialog.options.shown?.(refresh), [dialog])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a refresh asks again for the same query
  const items = useMemo(() => dialog.options.items(query).slice(0, 50), [dialog, query, version])
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = ref.current!
    if (!element.open) element.showModal()
    return () => element.close()
  }, [])
  useEffect(() => {
    ref.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [index])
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
    <dialog
      ref={ref}
      className="topos-palette"
      aria-label={dialog.options.placeholder}
      onCancel={(event) => {
        event.preventDefault()
        ctx.dialogs.close()
      }}
      onClick={(event) => {
        if (event.target === ref.current) ctx.dialogs.close()
      }}
    >
      <input
        className="topos-palette-input"
        placeholder={dialog.options.placeholder}
        aria-label={dialog.options.placeholder}
        value={query}
        autoFocus
        onChange={(event) => {
          setQuery(event.target.value)
          setIndex(0)
        }}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded="true"
        aria-controls="topos-palette-list"
        aria-activedescendant={items[index] ? `topos-palette-${index}` : undefined}
      />
      <div id="topos-palette-list" className="topos-palette-list" role="listbox">
        {items.length === 0 && <p className="topos-palette-empty">{dialog.options.empty ?? t('core.palette.none')}</p>}
        {items.map((item, i) => (
          <Row
            key={item.id}
            id={`topos-palette-${i}`}
            role="option"
            aria-selected={i === index}
            data-index={i}
            data-id={item.id}
            selected={i === index}
            title={item.label}
            trailing={item.hint ? { kind: 'badge', text: item.hint } : item.detail ? { kind: 'text', text: item.detail } : undefined}
            onMouseMove={() => setIndex(i)}
            onClick={() => choose(i)}
          />
        ))}
      </div>
    </dialog>
  )
}

const keys = new WeakMap<OpenDialog, number>()
let nextKey = 0
/** A key per dialog, so a dialog replacing another of the same kind starts afresh. */
const keyOf = (dialog: OpenDialog) => keys.get(dialog) ?? (keys.set(dialog, ++nextKey), nextKey)

/** Renders the open dialog, if any. */
export function DialogHost({ ctx }: { ctx: Context }) {
  const dialog = useObservable(ctx.dialogs.current)
  if (!dialog) return null
  switch (dialog.kind) {
    case 'prompt':
      return <Prompt key={keyOf(dialog)} ctx={ctx} dialog={dialog} />
    case 'confirm':
      return <Confirm key={keyOf(dialog)} ctx={ctx} dialog={dialog} />
    case 'picker':
      return <Palette key={keyOf(dialog)} ctx={ctx} dialog={dialog} />
  }
}
