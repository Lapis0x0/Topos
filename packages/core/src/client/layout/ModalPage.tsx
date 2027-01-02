import { useEffect, useRef } from 'react'
import type { Context } from '@topos/cordis'
import { IconButton, useExitAnimation } from '@topos/ui'
import { useObservable, useT } from '../ui/hooks.ts'
import { PageShell } from './PageShell.tsx'

/**
 * The page the workspace shows in a dialog (`ctx.workspace.openModal`): the
 * same page shell as a tab, in a modal dialog element, so the rest of the
 * window is inert while it is open. Escape, the close button or a click
 * outside closes it.
 */
export function ModalPage({ ctx }: { ctx: Context }) {
  const tab = useObservable(ctx.workspace.modal)
  if (!tab) return null
  return <ModalFrame key={tab.id} ctx={ctx} />
}

function ModalFrame({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const tab = useObservable(ctx.workspace.modal)
  const ref = useRef<HTMLDialogElement>(null)
  useExitAnimation(ref, { size: 'panel', modal: true })
  useEffect(() => {
    const element = ref.current!
    if (!element.open) element.showModal()
    return () => element.close()
  }, [])
  if (!tab) return null
  const close = () => ctx.workspace.closeModal()
  return (
    <dialog
      ref={ref}
      className="topos-modal-page"
      aria-label={tab.address}
      onCancel={(event) => {
        // React also passes on the Escape of a dialog opened in this one
        if (event.target !== ref.current) return
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        // a click on the backdrop lands on the dialog element itself
        if (event.target === ref.current) close()
      }}
    >
      <PageShell
        ctx={ctx}
        tab={tab}
        area="modal"
        active
        headerEnd={<IconButton icon="close" size="sm" label={t('core.dialog.close')} onClick={close} />}
      />
    </dialog>
  )
}
