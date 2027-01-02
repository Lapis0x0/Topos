import { useState } from 'react'
import type { Context } from '@topos/cordis'
import { useObservable, useT } from '@topos/core/client'
import { AGENT_CONFIG, settingsIn, updateSettings } from './settings.ts'

/** The models everything about AI takes its answers from, and what every conversation begins with. */
export function ModelSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const { systemPrompt = '' } = settingsIn(useObservable(ctx.config.values(AGENT_CONFIG)))
  return (
    <Prompt
      key={systemPrompt}
      label={t('agent.settings.systemPrompt')}
      description={t('agent.settings.systemPromptDescription')}
      value={systemPrompt}
      onChange={(text) => void updateSettings(ctx, (current) => ({ ...current, systemPrompt: text }))}
    />
  )
}

/** A prompt, kept when the person leaves the field. */
function Prompt({
  label,
  description,
  value,
  onChange,
}: Record<'label' | 'description' | 'value', string> & { onChange(value: string): void }) {
  const [draft, setDraft] = useState(value)
  return (
    <div className="topos-setting topos-agent-settings-prompt">
      <div className="topos-setting-text">
        <div className="topos-setting-label">{label}</div>
        <div className="topos-setting-description">{description}</div>
      </div>
      <textarea
        aria-label={label}
        rows={5}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => draft !== value && onChange(draft)}
      />
    </div>
  )
}
