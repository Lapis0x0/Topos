import { cx, useExitAnimation, useModal } from '@topos/ui'
import { useId, useRef, useSyncExternalStore } from 'react'
import { useApp } from '../../contexts/app-context.tsx'
import type { OpenModal } from '../../platform/modals.ts'

/** Shows the dialogs of the view. One per view, under its providers. */
export function ModalHost() {
  const { modals } = useApp()
  const open = useSyncExternalStore(modals.subscribe, modals.getSnapshot)
  return open.map((modal) => <ModalFrame key={modal.id} modal={modal} onClose={() => modals.close(modal.id)} />)
}

function ModalFrame({ modal, onClose }: { modal: OpenModal; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useExitAnimation(ref, { size: 'panel', modal: true })
  const handlers = useModal(ref, onClose)
  return (
    <dialog
      ref={ref}
      className={cx('topos-dialog topos-agent-modal', modal.className)}
      aria-labelledby={modal.title ? titleId : undefined}
      {...handlers}
    >
      {modal.title && (
        <h2 id={titleId} className="topos-dialog-title">
          {modal.title}
        </h2>
      )}
      <div className="topos-agent-modal-body">{modal.render(onClose)}</div>
    </dialog>
  )
}
