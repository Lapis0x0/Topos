import { useState } from 'react'
import type { Context } from '@topos/cordis'
import { useObservable, useT } from '@topos/core/client'
import { SettingCard, SettingRow, Switch } from '@topos/ui'
import { AGENT_CONFIG, settingsIn, updateChatOptions } from '../settings.ts'

const useChatOptions = (ctx: Context) => settingsIn(useObservable(ctx.config.values(AGENT_CONFIG))).chatOptions

/** How large the chat is drawn. */
export function ScaleSetting({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const { chatFontScale = 1 } = useChatOptions(ctx)
  return (
    <SettingRow label={t('agent.settings.scale')} description={t('agent.settings.scaleDescription')}>
      <Scale
        label={t('agent.settings.scale')}
        value={chatFontScale}
        onChange={(value) => void updateChatOptions(ctx, { chatFontScale: value === 1 ? undefined : value })}
      />
    </SettingRow>
  )
}

/** What an exported conversation holds. */
export function ExportSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const options = useChatOptions(ctx)
  const toggle = (key: 'chatExportIncludeThinking' | 'chatExportIncludeToolCalls', name: string) => (
    <SettingRow label={t(`agent.settings.${name}`)} description={t(`agent.settings.${name}Description`)}>
      <Switch
        label={t(`agent.settings.${name}`)}
        checked={options[key] ?? false}
        onChange={(value) => void updateChatOptions(ctx, { [key]: value })}
      />
    </SettingRow>
  )
  return (
    <SettingCard title={t('agent.settings.export')}>
      {toggle('chatExportIncludeThinking', 'exportThinking')}
      {toggle('chatExportIncludeToolCalls', 'exportToolCalls')}
    </SettingCard>
  )
}

/** 70% to 150%, kept when the person lets go. */
function Scale({ label, value, onChange }: { label: string; value: number; onChange(value: number): void }) {
  // held until the slider is left, so that it stays the same element and the keys go on moving it
  const [draft, setDraft] = useState<number | null>(null)
  const shown = draft ?? value
  const save = () => shown !== value && onChange(shown)
  return (
    <span className="topos-agent-settings-scale">
      <input
        type="range"
        aria-label={label}
        min={0.7}
        max={1.5}
        step={0.05}
        value={shown}
        onChange={(event) => setDraft(Math.round(Number(event.target.value) * 100) / 100)}
        onPointerUp={save}
        onKeyUp={save}
        onBlur={() => {
          save()
          setDraft(null)
        }}
      />
      <span>{Math.round(shown * 100)}%</span>
    </span>
  )
}
