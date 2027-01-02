import * as Popover from '@radix-ui/react-popover'
import { enterTopLayer } from '@topos/ui'
import { type ComponentPropsWithoutRef, type RefObject, forwardRef } from 'react'

import { useLayerRoot } from './layer-root.ts'
import { type YoloPopoverProps, resolveYoloPopoverClassName, resolveYoloPopoverStyle } from './types.ts'

type RadixContentProps = ComponentPropsWithoutRef<typeof Popover.Content>

export type YoloPopoverContentProps = Omit<RadixContentProps, 'className'> &
  YoloPopoverProps & {
    /**
     * Trigger (or anchor) ref. The popover is mounted in the dialog around it,
     * if any: everything outside an open dialog is inert.
     */
    anchorRef: RefObject<Element | null>
    /** Extra class on the inner Content (escape hatch). */
    className?: string
  }

/**
 * Wraps `Popover.Portal` + `Popover.Content`. Same surface system as
 * `<YoloDropdownContent>` but for non-menu popovers (Radix Popover primitive).
 */
export const YoloPopoverContent = forwardRef<HTMLDivElement, YoloPopoverContentProps>(function YoloPopoverContent(
  { variant, minWidth, maxWidth, maxHeight, anchorRef, className, style, children, ...rest },
  ref,
) {
  const container = useLayerRoot(anchorRef)
  return (
    <Popover.Portal container={container}>
      {/* Radix places the content itself; this only puts it in front */}
      <div ref={enterTopLayer}>
        <Popover.Content
          collisionPadding={8}
          ref={ref}
          className={resolveYoloPopoverClassName(variant, className)}
          style={resolveYoloPopoverStyle({ minWidth, maxWidth, maxHeight }, style)}
          {...rest}
        >
          {children}
        </Popover.Content>
      </div>
    </Popover.Portal>
  )
})
