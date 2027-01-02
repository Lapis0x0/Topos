import { useState } from 'react'
import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { Button, Dialog, SegmentedControl, TextField } from '@topos/ui'
import { AssistantIcon } from '../../components/chat-view/agent-picker/AssistantIcon.tsx'
import type { AssistantIcon as Icon } from '../../core/assistants/types.ts'
import type { ChatIconName } from '../../platform/icon-paths.ts'

const ICONS: readonly ChatIconName[] = [
  'bot',
  'sparkles',
  'brain',
  'zap',
  'lightbulb',
  'message-square',
  'book-open',
  'graduation-cap',
  'flask-conical',
  'pen-tool',
  'pencil',
  'quote',
  'search',
  'globe',
  'target',
  'eye',
  'image',
  'terminal',
  'wrench',
  'blocks',
  'puzzle',
  'layers',
  'layout-dashboard',
  'presentation',
  'briefcase',
  'coins',
  'folder',
  'file-text',
  'check-square',
  'list-todo',
  'link',
  'infinity',
]

const EMOJI = [...'🤖🧠✨⚡🚀⭐🔥💡🎯🎨📝📚📖🔍🔬🧪💻🛠🧩📊📈💼🎓🌍🌱🌙☕🎵🎮🐱🦊🦉']

/** An icon of the set, an emoji, or Topos's mark again. */
export function IconPicker({ ctx, icon, onChoose, onClose }: { ctx: Context; icon?: Icon; onChoose(icon?: Icon): void; onClose(): void }) {
  const t = useT(ctx)
  const [type, setType] = useState<Icon['type']>(icon?.type ?? 'icon')
  const [own, setOwn] = useState('')
  const values: readonly string[] = type === 'icon' ? ICONS : EMOJI
  return (
    <Dialog
      title={t('agent.assistants.chooseIcon')}
      onClose={onClose}
      actions={
        <>
          <Button variant="ghost" onClick={() => onChoose(undefined)}>
            {t('agent.assistants.defaultIcon')}
          </Button>
          <Button onClick={onClose}>{t('agent.assistants.cancel')}</Button>
        </>
      }
    >
      <SegmentedControl
        label={t('agent.assistants.chooseIcon')}
        value={type}
        options={[
          { value: 'icon', label: t('agent.assistants.icons') },
          { value: 'emoji', label: 'Emoji' },
        ]}
        onChange={(value) => setType(value)}
      />
      <div className="topos-agents-icons">
        {values.map((value) => (
          <button
            key={value}
            type="button"
            className="topos-agents-avatar"
            aria-label={value}
            aria-pressed={icon?.type === type && icon.value === value}
            onClick={() => onChoose({ type, value })}
          >
            <AssistantIcon icon={{ type, value }} />
          </button>
        ))}
      </div>
      {type === 'emoji' && (
        <form
          className="topos-agents-icon-choice"
          onSubmit={(event) => {
            event.preventDefault()
            // one character as people count them
            const [first] = new Intl.Segmenter().segment(own.trim())
            if (first) onChoose({ type, value: first.segment })
          }}
        >
          <TextField
            label={t('agent.assistants.ownEmoji')}
            showLabel={false}
            placeholder={t('agent.assistants.ownEmoji')}
            value={own}
            onChange={setOwn}
          />
          <Button type="submit" disabled={!own.trim()}>
            {t('agent.assistants.use')}
          </Button>
        </form>
      )}
    </Dialog>
  )
}
