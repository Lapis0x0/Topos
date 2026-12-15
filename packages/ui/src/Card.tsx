import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Icon, type IconSource } from './Icon.tsx'

export interface CardProps {
  icon: IconSource
  title: string
  /** Opens what the card shows; the title becomes a button. */
  onOpen?: () => void
  /** Labels of the fold toggle, already translated. */
  expandLabel: string
  collapseLabel: string
  /** Buttons at the right of the header, such as pin and close on a float. */
  actions?: ReactNode
  children?: ReactNode
}

/**
 * Something shown inside something else: an embedded note, a note on a
 * whiteboard. The frame is the same for every kind of thing; only the body
 * differs. A body taller than `--topos-card-max-height` is folded, with a
 * toggle to read the rest.
 */
export function Card({ icon, title, onOpen, expandLabel, collapseLabel, actions, children }: CardProps) {
  const body = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [tall, setTall] = useState(false)
  const [expanded, setExpanded] = useState(false)

  useLayoutEffect(() => {
    const measure = () => {
      if (body.current && content.current) setTall(content.current.offsetHeight > body.current.clientHeight + 1 || expanded)
    }
    measure()
    if (typeof ResizeObserver === 'undefined' || !content.current) return
    const observer = new ResizeObserver(measure)
    observer.observe(content.current)
    return () => observer.disconnect()
  }, [expanded])

  return (
    <div className="topos-card">
      <div className="topos-card-header">
        <Icon icon={icon} size={13} />
        {onOpen ? (
          <button type="button" className="topos-card-title" onClick={onOpen}>
            {title}
          </button>
        ) : (
          <span className="topos-card-title">{title}</span>
        )}
        {actions && <span className="topos-card-actions">{actions}</span>}
      </div>
      <div
        ref={body}
        className="topos-card-body"
        data-folded={tall && !expanded ? 'true' : undefined}
        data-expanded={expanded || undefined}
      >
        <div ref={content}>{children}</div>
      </div>
      {tall && (
        <button type="button" className="topos-card-fold" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <Icon icon={expanded ? 'chevronUp' : 'chevronDown'} size={13} />
          {expanded ? collapseLabel : expandLabel}
        </button>
      )}
    </div>
  )
}
