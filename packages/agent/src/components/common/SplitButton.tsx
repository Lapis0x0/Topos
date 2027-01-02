import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { ChevronDown } from '../../platform/icons.tsx'
import { useRef, useState } from 'react'

import { YoloDropdownContent } from './popover/index.ts'

type SplitButtonProps = {
  primaryText: string
  menuOptions: {
    label: string
    onClick: () => void
  }[]
  onPrimaryClick: () => void
}

export function SplitButton({ primaryText, menuOptions, onPrimaryClick }: SplitButtonProps) {
  const [isOpen, setIsOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  return (
    <div className="topos-agent-split-button">
      <button onClick={onPrimaryClick} className="topos-agent-split-button-primary">
        {primaryText}
      </button>
      <DropdownMenu.Root open={isOpen} onOpenChange={setIsOpen}>
        <DropdownMenu.Trigger ref={triggerRef} className="topos-agent-split-button-toggle" aria-label="Show more options">
          <ChevronDown size={16} />
        </DropdownMenu.Trigger>
        <YoloDropdownContent anchorRef={triggerRef} variant="default" minWidth={180} maxHeight={400}>
          <ul>
            {menuOptions.map((option) => (
              <DropdownMenu.Item key={option.label} onSelect={option.onClick} asChild>
                <li>{option.label}</li>
              </DropdownMenu.Item>
            ))}
          </ul>
        </YoloDropdownContent>
      </DropdownMenu.Root>
    </div>
  )
}
