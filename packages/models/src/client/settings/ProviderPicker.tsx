import { useState } from 'react'
import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { Button, Dialog, Icon } from '@topos/ui'
import { CUSTOM_PRESET, PRESET_CATEGORIES, PRESETS, type ProviderPreset } from '../../shared/index.ts'
import { useModelsConfig } from './controls.tsx'
import { ProviderIcon } from './ProviderIcon.tsx'
import { API_LABELS } from './ProviderForm.tsx'

const CATEGORIES = ['all', ...PRESET_CATEGORIES] as const

const matches = (query: string, ...names: string[]) => names.join(' ').toLowerCase().includes(query.trim().toLowerCase())

/** Every provider Topos knows, to add one of; or one of the person's own. */
export function ProviderPicker({ ctx, onPick, onClose }: { ctx: Context; onPick(preset: ProviderPreset): void; onClose(): void }) {
  const t = useT(ctx)
  const { providers } = useModelsConfig(ctx)
  // what is typed counts from Enter on: the tiles do not jump about at every letter
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('all')
  const added = new Set(providers.map(({ preset }) => preset))

  const customName = t('models.picker.custom')
  const found = PRESETS.filter(
    (preset) => (category === 'all' || preset.category === category) && matches(query, preset.name, preset.id, preset.monogram),
  )
  const custom = category === 'all' && matches(query, customName, CUSTOM_PRESET.name, 'openai-compatible')

  return (
    <Dialog
      title={t('models.providers.add')}
      width="wide"
      actions={<Button onClick={onClose}>{t('models.cancel')}</Button>}
      onClose={onClose}
    >
      <div className="topos-models-picker">
        <div className="topos-models-picker-search">
          <Icon icon="search" size={14} />
          <input
            className="topos-input"
            autoFocus
            aria-label={t('models.picker.search')}
            placeholder={t('models.picker.search')}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value)
              if (!event.target.value) setQuery('')
            }}
            onKeyDown={(event) => event.key === 'Enter' && !event.nativeEvent.isComposing && setQuery(draft)}
          />
          <span className="topos-models-count">
            {found.length + Number(custom)} / {PRESETS.length + 1}
          </span>
        </div>
        <div className="topos-models-chips">
          {CATEGORIES.map((id) => (
            <button key={id} type="button" className="topos-models-chip" aria-pressed={category === id} onClick={() => setCategory(id)}>
              {t(`models.picker.category.${id}`)}
              <span className="topos-models-count">
                {id === 'all' ? PRESETS.length : PRESETS.filter((preset) => preset.category === id).length}
              </span>
            </button>
          ))}
        </div>
        <div className="topos-models-tiles">
          {custom && (
            <Tile
              preset={CUSTOM_PRESET}
              name={customName}
              badges={[t('models.picker.customDescription')]}
              onClick={() => onPick(CUSTOM_PRESET)}
            />
          )}
          {found.map((preset) => {
            const [api] = preset.apis
            const compatible = api === 'openai-compatible'
            // a gateway speaks the protocol of another, so that one is named
            const protocol = compatible
              ? t('models.picker.compatible')
              : preset.category === 'gateway'
                ? API_LABELS[api!]
                : t('models.picker.native')
            return (
              <Tile
                key={preset.id}
                preset={preset}
                name={preset.name}
                badges={[protocol]}
                own={!compatible}
                added={added.has(preset.id) ? t('models.added') : undefined}
                onClick={() => onPick(preset)}
              />
            )
          })}
        </div>
        {!custom && found.length === 0 && <p className="topos-models-empty">{t('models.picker.empty')}</p>}
      </div>
    </Dialog>
  )
}

interface TileProps {
  preset: ProviderPreset
  name: string
  badges: string[]
  /** It speaks a protocol other than OpenAI's common one. */
  own?: boolean
  added?: string
  onClick(): void
}

const Tile = ({ preset, name, badges, own, added, onClick }: TileProps) => (
  <button type="button" className="topos-models-tile" data-preset={preset.id} onClick={onClick}>
    <ProviderIcon preset={preset} />
    <span className="topos-models-tile-text">
      <span className="topos-models-tile-name">{name}</span>
      <span className="topos-models-tile-badges">
        {badges.map((badge) => (
          <span key={badge} className="topos-models-badge" data-tone={own ? 'orange' : undefined}>
            {badge}
          </span>
        ))}
        {added && (
          <span className="topos-models-badge" data-tone="purple">
            {added}
          </span>
        )}
      </span>
    </span>
  </button>
)
