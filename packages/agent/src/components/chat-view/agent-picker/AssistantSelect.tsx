import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { useRef, useState, useSyncExternalStore } from 'react'
import { useApp } from '../../../contexts/app-context.tsx'
import { findAssistant } from '../../../core/assistants/types.ts'
import { Check, ChevronDown, ChevronUp } from '../../../platform/icons.tsx'
import { YoloDropdownContent } from '../../common/popover/index.ts'
import { AssistantIcon } from './AssistantIcon.tsx'

/** Which of the assistants of Topos's own agent is asked, for an input box without the header of the chat window. */
export function AssistantSelect({ value, disabled, onChange }: { value?: string; disabled: boolean; onChange: (id: string) => void }) {
  const app = useApp()
  const settings = useSyncExternalStore(app.assistants.subscribe, app.assistants.getSnapshot)
  const current = findAssistant(settings, value)
  const [isOpen, setIsOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <DropdownMenu.Root open={isOpen} onOpenChange={setIsOpen}>
      <DropdownMenu.Trigger ref={trigger} disabled={disabled} className="topos-agent-chat-input-model-select topos-agent-assistant-select">
        <span className="topos-agent-assistant-select-icon">
          <AssistantIcon icon={current.icon} />
        </span>
        <div className="topos-agent-chat-input-model-select-model-name">{current.name}</div>
        <div className="topos-agent-chat-input-model-select-icon">{isOpen ? <ChevronUp size={10} /> : <ChevronDown size={10} />}</div>
      </DropdownMenu.Trigger>
      <YoloDropdownContent
        anchorRef={trigger}
        variant="default"
        minWidth={200}
        maxWidth={300}
        maxHeight={320}
        side="top"
        sideOffset={8}
        align="start"
      >
        <DropdownMenu.RadioGroup value={current.id} onValueChange={onChange}>
          {settings.assistants.map(({ id, name, icon }) => (
            <DropdownMenu.RadioItem key={id} value={id} className="topos-agent-popover-item topos-agent-assistant-select-item">
              <span className="topos-agent-assistant-select-icon">
                <AssistantIcon icon={icon} />
              </span>
              <span className="topos-agent-assistant-select-name">{name}</span>
              {id === current.id && <Check size={12} />}
            </DropdownMenu.RadioItem>
          ))}
        </DropdownMenu.RadioGroup>
      </YoloDropdownContent>
    </DropdownMenu.Root>
  )
}
