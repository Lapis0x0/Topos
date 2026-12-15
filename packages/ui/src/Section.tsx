import { useId, useState, type ReactNode } from 'react'
import { Button } from './Button.tsx'
import { Icon, type IconSource } from './Icon.tsx'

export interface SectionProps {
  title: string
  /** Shown at the right of the heading. */
  count?: number
  /** Whether the heading folds the section. Default true. */
  collapsible?: boolean
  /** Starting state when the section manages its own folding. Default true. */
  defaultOpen?: boolean
  children: ReactNode
}

/** A foldable group inside a view: a 26 px heading in small grey type, then its rows. */
export function Section({ title, count, collapsible = true, defaultOpen = true, children }: SectionProps) {
  const [open, setOpen] = useState(defaultOpen)
  const bodyId = useId()
  const heading = (
    <>
      {collapsible && <Icon icon={open ? 'chevronDown' : 'chevronRight'} size={12} />}
      <span className="topos-section-title">{title}</span>
      {count !== undefined && <span className="topos-section-count">{count}</span>}
    </>
  )
  return (
    <section className="topos-section" aria-label={title}>
      {collapsible ? (
        <button type="button" className="topos-section-heading" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
          {heading}
        </button>
      ) : (
        <div className="topos-section-heading">{heading}</div>
      )}
      <div id={bodyId} className="topos-section-body" hidden={!open}>
        {children}
      </div>
    </section>
  )
}

export interface EmptyStateProps {
  icon?: IconSource
  title: string
  description?: string
  /** At most one way forward. */
  action?: { label: string; run(): void }
  /** Red icon, for a view that failed. */
  tone?: 'neutral' | 'danger'
}

/** What a view shows when it has nothing, is broken, or found nothing. Views supply the words; the look is fixed. */
export function EmptyState({ icon, title, description, action, tone = 'neutral' }: EmptyStateProps) {
  return (
    <div className="topos-empty-state" data-tone={tone}>
      {icon && <Icon icon={icon} size={28} />}
      <div className="topos-empty-state-title">{title}</div>
      {description && <div className="topos-empty-state-description">{description}</div>}
      {action && (
        <Button size="sm" onClick={action.run}>
          {action.label}
        </Button>
      )}
    </div>
  )
}
