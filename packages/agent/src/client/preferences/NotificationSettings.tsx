import { useState } from 'react'
import type { Context } from '@topos/cordis'
import { SettingRow, useObservable, useT } from '@topos/core/client'
import { Card } from '@topos/models/client'
import { SegmentedControl, Switch } from '@topos/ui'
import type { NotificationOptions } from '../../settings/settings.ts'
import { AGENT_CONFIG, settingsIn, updateSettings } from '../settings.ts'

const permission = () => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)

/** When and how the person is told about a conversation they are not watching. */
export function NotificationSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const options = settingsIn(useObservable(ctx.config.values(AGENT_CONFIG))).notificationOptions ?? {}
  const [granted, setGranted] = useState(permission)
  const channel = options.channel ?? 'sound'

  const change = (patch: Partial<NotificationOptions>) => {
    const next = { ...options, ...patch }
    // asked while the person's click is still being answered, as browsers require
    if (next.enabled && next.channel && next.channel !== 'sound' && permission() === 'default') {
      void Notification.requestPermission().then(setGranted)
    }
    void updateSettings(ctx, (current) => ({ ...current, notificationOptions: next }))
  }
  const toggle = (key: 'enabled' | 'notifyOnApprovalRequired' | 'notifyOnTaskCompleted', name: string, fallback: boolean) => (
    <SettingRow label={t(`agent.settings.notifications.${name}`)} description={t(`agent.settings.notifications.${name}Description`)}>
      <Switch
        label={t(`agent.settings.notifications.${name}`)}
        checked={options[key] ?? fallback}
        onChange={(value) => change({ [key]: value })}
      />
    </SettingRow>
  )
  const blocked = channel !== 'sound' && (granted === 'denied' || granted === 'unsupported')

  return (
    <Card title={t('agent.settings.notifications.title')}>
      {toggle('enabled', 'enabled', false)}
      {options.enabled && (
        <>
          <SettingRow
            label={t('agent.settings.notifications.channel')}
            description={t(blocked ? `agent.settings.notifications.${granted}` : 'agent.settings.notifications.channelDescription')}
          >
            <SegmentedControl
              label={t('agent.settings.notifications.channel')}
              value={channel}
              options={(['sound', 'system', 'both'] as const).map((value) => ({
                value,
                label: t(`agent.settings.notifications.channel.${value}`),
              }))}
              onChange={(value) => change({ channel: value })}
            />
          </SettingRow>
          <SettingRow label={t('agent.settings.notifications.timing')} description={t('agent.settings.notifications.timingDescription')}>
            <SegmentedControl
              label={t('agent.settings.notifications.timing')}
              value={options.timing ?? 'when-unfocused'}
              options={[
                { value: 'always', label: t('agent.settings.notifications.timing.always') },
                { value: 'when-unfocused', label: t('agent.settings.notifications.timing.unfocused') },
              ]}
              onChange={(timing) => change({ timing })}
            />
          </SettingRow>
          {toggle('notifyOnApprovalRequired', 'approval', true)}
          {toggle('notifyOnTaskCompleted', 'completed', true)}
        </>
      )}
    </Card>
  )
}
