import { useEffect, useState } from 'react'
import { formatSize, useT, type SettingsSectionProps } from '@topos/core/client'
import { Button, Select, SettingCard, SettingRow } from '@topos/ui'
import { CACHE_LIMITS, CACHE_PARTS, type CacheUsage } from '../shared/cache.ts'

const UNLIMITED = 'none'
const valueOf = (limit: number | null) => (limit === null ? UNLIMITED : String(limit))
/** A whole number of a unit, as limits are. */
const limitLabel = (bytes: number) => formatSize(bytes).replace('.0', '')

/** What boards keep on this device to open faster: how much it takes, how much it may, and the way to be rid of it. */
export function CacheSettings({ ctx }: SettingsSectionProps) {
  const translate = useT(ctx)
  const t = (key: string, params?: Record<string, string>) => translate(`whiteboard.settings.cache.${key}`, params)
  const [usage, setUsage] = useState<CacheUsage | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let stale = false
    const stop = ctx.remote.subscribe('whiteboard/cache', setUsage)
    // measured on the disk
    void ctx.remote
      .service('whiteboard')
      .cacheUsage()
      .then(
        (now) => !stale && setUsage(now),
        (error: unknown) => ctx.logger('whiteboard').error(error),
      )
    return () => {
      stale = true
      stop()
    }
  }, [ctx])

  const change = async (ask: (cache: ReturnType<typeof ctx.remote.service<'whiteboard'>>) => Promise<CacheUsage>) => {
    setBusy(true)
    try {
      setUsage(await ask(ctx.remote.service('whiteboard')))
    } catch (error) {
      ctx.notifications.show({ message: t('failed', { message: error instanceof Error ? error.message : String(error) }) })
    } finally {
      setBusy(false)
    }
  }
  const total = usage && CACHE_PARTS.reduce((sum, part) => sum + usage.bytes[part], 0)
  const limits = usage && !CACHE_LIMITS.includes(usage.limit) ? [usage.limit, ...CACHE_LIMITS] : CACHE_LIMITS
  return (
    <SettingCard title={t('title')} description={t('about')}>
      <SettingRow
        stacked
        label={t('used')}
        description={t('usedAbout')}
        aside={<span className="topos-whiteboard-cache-total">{total === null ? '' : formatSize(total)}</span>}
      >
        <dl className="topos-whiteboard-cache-parts">
          {CACHE_PARTS.map((part) => (
            <div key={part} data-part={part}>
              <dt>{t(`parts.${part}`)}</dt>
              <dd>{usage ? formatSize(usage.bytes[part]) : ''}</dd>
            </div>
          ))}
        </dl>
      </SettingRow>
      <SettingRow label={t('limit')} description={t('limitAbout')}>
        {usage && (
          <Select
            label={t('limit')}
            value={valueOf(usage.limit)}
            disabled={busy}
            options={limits.map((limit) => ({ value: valueOf(limit), label: limit === null ? t('unlimited') : limitLabel(limit) }))}
            onChange={(value) => void change((cache) => cache.setCacheLimit(value === UNLIMITED ? null : Number(value)))}
          />
        )}
      </SettingRow>
      <SettingRow label={t('clear')} description={t('clearAbout')}>
        <Button size="sm" disabled={busy || !total} onClick={() => void change((cache) => cache.clearCache())}>
          {t('clearNow')}
        </Button>
      </SettingRow>
    </SettingCard>
  )
}
