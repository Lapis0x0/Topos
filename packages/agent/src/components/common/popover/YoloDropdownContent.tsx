import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { enterTopLayer, layerRoot } from '@topos/ui'
import { type ComponentPropsWithoutRef, type RefObject, forwardRef } from 'react'

import { type YoloPopoverProps, resolveYoloPopoverClassName, resolveYoloPopoverStyle } from './types.ts'

type RadixContentProps = ComponentPropsWithoutRef<typeof DropdownMenu.Content>

export type YoloDropdownContentProps = Omit<RadixContentProps, 'className'> &
  YoloPopoverProps & {
    /**
     * Trigger (or anchor) ref. The popover is mounted in the dialog around it,
     * if any: everything outside an open dialog is inert.
     */
    anchorRef: RefObject<Element | null>
    /** Explicit Portal container override. Takes precedence over `anchorRef`. */
    container?: HTMLElement
    /** Extra class on the inner Content (escape hatch for consumer-specific tweaks). */
    className?: string
  }

/**
 * Wraps `DropdownMenu.Portal` + `DropdownMenu.Content` with the YOLO popover
 * surface system. All sizing/visual concerns are declared via props; never
 * inherit from a shared CSS class.
 */
export const YoloDropdownContent = forwardRef<HTMLDivElement, YoloDropdownContentProps>(function YoloDropdownContent(
  { variant, minWidth, maxWidth, maxHeight, anchorRef, container, className, style, children, ...rest },
  ref,
) {
  const portalContainer = container ?? (anchorRef.current ? layerRoot(anchorRef.current) : undefined)
  return (
    <DropdownMenu.Portal container={portalContainer}>
      {/* Radix places the content itself; this only puts it in front */}
      <div ref={enterTopLayer}>
        <DropdownMenu.Content
          collisionPadding={8}
          ref={ref}
          className={resolveYoloPopoverClassName(variant, className)}
          style={resolveYoloPopoverStyle({ minWidth, maxWidth, maxHeight }, style)}
          {...rest}
        >
          {children}
        </DropdownMenu.Content>
      </div>
    </DropdownMenu.Portal>
  )
})
