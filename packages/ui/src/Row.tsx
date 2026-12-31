import { useEffect, useRef, useState, type HTMLAttributes } from 'react'
import { cx } from './Button.tsx'
import { Icon, type IconSource } from './Icon.tsx'

/**
 * The vocabulary a row is drawn from. A plugin describes its objects with
 * these parts and the framework draws them, so every row in every list looks
 * and behaves the same. New needs extend this vocabulary; rows are never
 * rendered by plugins themselves.
 */
export type RowLeading =
  | { kind: 'icon'; icon: IconSource }
  | { kind: 'checkbox'; checked: boolean; label: string; onToggle(checked: boolean): void }
  | { kind: 'dot'; color: DotColor }

export type RowTrailing =
  | { kind: 'text'; text: string }
  | { kind: 'badge'; text: string }
  | { kind: 'count'; value: number }
  /** A file's type, by its extension. */
  | { kind: 'extension'; extension: string }

/**
 * A mark another plugin adds to someone else's row or reference, in one of
 * three forms: a short label (`冲突`), a colored dot (unread), or one letter
 * (Git's M, A, U). `label` always names it, as the tooltip and for screen
 * readers. Marks never hold components.
 */
export type RowDecoration = {
  id: string
  label: string
  /** Run when the mark is clicked; the click does not reach the row. */
  onClick?(): void
} & (
  { kind?: 'text'; tone?: 'neutral' | 'danger' } | { kind: 'dot'; color: DotColor } | { kind: 'letter'; letter: string; color?: DotColor }
)

/** One mark, as rows, references and the status bar draw it. */
export function Decoration({ decoration }: { decoration: RowDecoration }) {
  let mark
  switch (decoration.kind) {
    case 'dot':
      mark = <span className="topos-dot topos-mark-dot" data-color={decoration.color} role="img" aria-label={decoration.label} />
      break
    case 'letter':
      mark = (
        <span className="topos-mark-letter" data-color={decoration.color} aria-label={decoration.label}>
          {decoration.letter}
        </span>
      )
      break
    default:
      mark = (
        <span className="topos-badge" data-tone={decoration.tone}>
          {decoration.label}
        </span>
      )
  }
  const { onClick } = decoration
  if (!onClick) {
    return (
      <span className="topos-mark" title={decoration.label}>
        {mark}
      </span>
    )
  }
  return (
    <button
      type="button"
      className="topos-mark"
      title={decoration.label}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
    >
      {mark}
    </button>
  )
}

export type DotColor = 'gray' | 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple'

export interface RowProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  title: string
  leading?: RowLeading
  trailing?: RowTrailing
  decorations?: readonly RowDecoration[]
  /** Nesting depth in a tree; each level indents 16 px. */
  depth?: number
  /** For tree rows that have children. */
  disclosure?: 'open' | 'closed'
  /** The item open in front: medium weight, ink icon. */
  current?: boolean
  /** Part of a multiple selection. */
  selected?: boolean
  /** What is being dragged would land here. */
  dropTarget?: boolean
  /** The source of a drag in progress. */
  dragging?: boolean
  /** Points at something that does not exist yet, such as a link to a note not yet written. */
  unresolved?: boolean
  /** The row's content is still on its way; a skeleton stands in. */
  loading?: boolean
  /** Why the row cannot be read; shown in red at the end. */
  error?: string
  /** Edit the title in place. Enter commits, Escape cancels. */
  editing?: { label: string; onCommit(value: string): void; onCancel(): void }
}

export function Row({
  title,
  leading,
  trailing,
  decorations,
  depth = 0,
  disclosure,
  current,
  selected,
  dropTarget,
  dragging,
  unresolved,
  loading,
  error,
  editing,
  className,
  style,
  ...rest
}: RowProps) {
  return (
    <div
      {...rest}
      className={cx('topos-row', className)}
      style={{ ...style, paddingInlineStart: 8 + depth * 16 }}
      data-current={current || undefined}
      data-selected={selected || undefined}
      data-drop-target={dropTarget || undefined}
      data-dragging={dragging || undefined}
      data-unresolved={unresolved || undefined}
      data-error={error ? true : undefined}
    >
      {disclosure && (
        <span className="topos-row-disclosure">
          <Icon icon={disclosure === 'open' ? 'chevronDown' : 'chevronRight'} size={12} />
        </span>
      )}
      {loading ? (
        <>
          <span className="topos-skeleton" data-shape="icon" />
          <span className="topos-skeleton" data-shape="line" />
        </>
      ) : (
        <>
          {error ? <RowLeadingPart leading={{ kind: 'icon', icon: 'warning' }} /> : leading && <RowLeadingPart leading={leading} />}
          {editing ? (
            <RowEditor title={title} editing={editing} />
          ) : (
            <span className="topos-row-title" title={title}>
              {title}
            </span>
          )}
          {decorations?.map((decoration) => (
            <Decoration key={decoration.id} decoration={decoration} />
          ))}
          {error ? (
            <span className="topos-row-trailing" data-tone="danger">
              {error}
            </span>
          ) : (
            trailing && <RowTrailingPart trailing={trailing} />
          )}
        </>
      )}
    </div>
  )
}

function RowLeadingPart({ leading }: { leading: RowLeading }) {
  switch (leading.kind) {
    case 'icon':
      return (
        <span className="topos-row-leading">
          <Icon icon={leading.icon} />
        </span>
      )
    case 'checkbox':
      return (
        <input
          type="checkbox"
          className="topos-row-checkbox"
          aria-label={leading.label}
          checked={leading.checked}
          onChange={(event) => leading.onToggle(event.target.checked)}
          onClick={(event) => event.stopPropagation()}
        />
      )
    case 'dot':
      return (
        <span className="topos-row-leading">
          <span className="topos-dot" data-color={leading.color} />
        </span>
      )
  }
}

function RowTrailingPart({ trailing }: { trailing: RowTrailing }) {
  switch (trailing.kind) {
    case 'text':
      return <span className="topos-row-trailing">{trailing.text}</span>
    case 'badge':
      return <span className="topos-badge">{trailing.text}</span>
    case 'count':
      return (
        <span className="topos-row-trailing" data-numeric="true">
          {trailing.value}
        </span>
      )
    case 'extension':
      return <span className="topos-row-extension">{trailing.extension}</span>
  }
}

function RowEditor({ title, editing }: { title: string; editing: NonNullable<RowProps['editing']> }) {
  const [value, setValue] = useState(title)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const field = input.current
    if (!field) return
    field.focus()
    // Select the name without its extension, as file managers do.
    const dot = title.lastIndexOf('.')
    field.setSelectionRange(0, dot > 0 ? dot : title.length)
  }, [title])
  return (
    <input
      ref={input}
      className="topos-row-editor"
      aria-label={editing.label}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') editing.onCommit(value)
        else if (event.key === 'Escape') editing.onCancel()
      }}
      onBlur={() => editing.onCommit(value)}
    />
  )
}
