import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useExitAnimation } from './motion.ts'

export interface DialogProps {
  title: string
  /** Body text or content under the title. */
  children?: ReactNode
  /** The buttons, primary last. */
  actions: ReactNode
  onClose(): void
  /** wide: 720 px for settings-like content; default 420 px for confirmations. */
  width?: 'default' | 'wide'
}

/**
 * A modal dialog on the native `<dialog>` element: the browser traps focus,
 * makes the rest of the page inert and closes on Escape. Render it only while
 * open; unmounting closes it.
 */
export function Dialog({ title, children, actions, onClose, width = 'default' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useExitAnimation(ref, { size: 'panel', modal: true })

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className="topos-dialog"
      data-width={width}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        // A click on the backdrop lands on the dialog element itself.
        if (event.target === ref.current) onClose()
      }}
    >
      <h2 id={titleId} className="topos-dialog-title">
        {title}
      </h2>
      {children !== undefined && <div className="topos-dialog-body">{children}</div>}
      <div className="topos-dialog-actions">{actions}</div>
    </dialog>
  )
}
