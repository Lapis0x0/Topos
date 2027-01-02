import { useState, type ReactNode } from 'react'
import type { Context } from '@topos/cordis'
import { hotkeyLabel, SettingRow, useObservable, useT } from '@topos/core/client'
import { editModels, ModelSelect, useModelsConfig, type Reasoning } from '@topos/models/client'
import { Button, SegmentedControl, Switch, TextField } from '@topos/ui'
import { COMPLETE } from '../completion/completion.ts'
import { readConfig, updateConfig, WRITING_CONFIG, type CompletionLength, type Trigger, type WritingConfig } from '../config.ts'
import { PRESET_CATEGORIES, PRESET_ICONS, presets, type Preset, type ResolvedPreset } from '../quick-ask/presets.ts'
import { SELECTION_MODES, selectionActions, type ResolvedAction, type SelectionAction, type SelectionMode } from '../selection/actions.ts'
import { Draft, LongTextRow, NumberRow, Select, TextRow } from './controls.tsx'
import { ListEditor } from './ListEditor.tsx'

const LENGTHS: readonly CompletionLength[] = ['short', 'medium', 'long']
const REASONING: readonly Reasoning[] = ['off', 'auto', 'low', 'medium', 'high']

const newId = () => crypto.randomUUID()

/** The settings of writing, in YOLO's order: Quick Ask, selected text, tab completion. */
export function WritingSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  useObservable(ctx.config.values(WRITING_CONFIG))
  useObservable(ctx.actions.overrides)
  const config = readConfig(ctx)
  const set = (patch: Partial<WritingConfig>) => void updateConfig(ctx, patch)
  const { defaults } = useModelsConfig(ctx)
  const [dialog, setDialog] = useState<'presets' | 'actions' | null>(null)
  const complete = ctx.actions.get(COMPLETE)
  const hotkey = complete && ctx.actions.hotkeyOf(complete)
  const toggle = (key: 'quickAskEnabled' | 'quickAskAutoDock' | 'selectionEnabled' | 'completionEnabled' | 'idleEnabled', text: string) => (
    <SettingRow label={t(`writing.settings.${text}`)} description={t(`writing.settings.${text}.description`)}>
      <Switch label={t(`writing.settings.${text}`)} checked={config[key]} onChange={(checked) => set({ [key]: checked })} />
    </SettingRow>
  )
  const number = (key: NumberKey, text: string, min: number, max?: number, unit = 1) => (
    <NumberRow
      label={t(`writing.settings.${text}`)}
      description={t(`writing.settings.${text}.description`)}
      value={Math.round(config[key] / unit)}
      min={min}
      max={max}
      onChange={(value) => set({ [key]: value * unit })}
    />
  )
  const model = (slot: 'writing' | 'completion') => (
    <SettingRow label={t(`writing.settings.model.${slot}`)} description={t(`writing.settings.model.${slot}.description`)}>
      <ModelSelect
        ctx={ctx}
        label={t(`writing.settings.model.${slot}`)}
        value={defaults[slot]}
        none={t(`writing.settings.model.${slot}.none`)}
        onChange={(chosen) => void editModels(ctx, (current) => ({ defaults: { ...current.defaults, [slot]: chosen } }))}
      />
    </SettingRow>
  )

  return (
    <div className="topos-writing-settings">
      {model('writing')}
      <Group title={t('writing.quickAsk')} description={t('writing.settings.quickAsk.about')}>
        {toggle('quickAskEnabled', 'quickAsk')}
        {config.quickAskEnabled && (
          <>
            {toggle('quickAskAutoDock', 'autoDock')}
            <TextRow
              label={t('writing.settings.trigger')}
              description={t('writing.settings.trigger.description')}
              value={config.quickAskTrigger}
              parse={(text) => (text.trim().length > 0 && text.trim().length <= 3 ? text.trim() : null)}
              onChange={(quickAskTrigger) => set({ quickAskTrigger })}
            />
            {number('quickAskContextBefore', 'contextBefore', 0)}
            {number('quickAskContextAfter', 'contextAfter', 0)}
            <SettingRow label={t('writing.presets')} description={t('writing.settings.presets.description')}>
              <span className="topos-writing-count">{t('writing.settings.count', { count: presets(ctx).length })}</span>
              <Button size="sm" onClick={() => setDialog('presets')}>
                {t('writing.settings.configure')}
              </Button>
            </SettingRow>
          </>
        )}
      </Group>

      <Group title={t('writing.selection')} description={t('writing.settings.selection.about')}>
        {toggle('selectionEnabled', 'selection')}
        {config.selectionEnabled && (
          <SettingRow label={t('writing.settings.actions')} description={t('writing.settings.actions.description')}>
            <span className="topos-writing-count">{t('writing.settings.count', { count: selectionActions(ctx).length })}</span>
            <Button size="sm" onClick={() => setDialog('actions')}>
              {t('writing.settings.configure')}
            </Button>
          </SettingRow>
        )}
      </Group>

      <Group
        title={t('writing.settings.completion.title')}
        description={hotkey ? t('writing.settings.completion.about', { key: hotkeyLabel(hotkey) }) : t('writing.settings.completion.noKey')}
      >
        {toggle('completionEnabled', 'completion')}
        {config.completionEnabled && (
          <>
            {model('completion')}
            <SettingRow label={t('writing.settings.reasoning')} description={t('writing.settings.reasoning.description')}>
              <Select
                label={t('writing.settings.reasoning')}
                value={config.completionReasoning}
                options={REASONING.map((value) => ({ value, label: t(`writing.reasoning.${value}`) }))}
                onChange={(completionReasoning) => set({ completionReasoning })}
              />
            </SettingRow>
            <SettingRow label={t('writing.settings.length')} description={t('writing.settings.length.description')}>
              <SegmentedControl
                label={t('writing.settings.length')}
                value={config.completionLength}
                options={LENGTHS.map((value) => ({ value, label: t(`writing.settings.length.${value}`) }))}
                onChange={(completionLength) => set({ completionLength })}
              />
            </SettingRow>
            {number('completionContext', 'context', 500, 50_000)}
            {number('completionTimeoutMs', 'timeout', 1, 120, 1000)}
            <LongTextRow
              label={t('writing.settings.constraints')}
              description={t('writing.settings.constraints.description')}
              value={config.completionConstraints}
              onChange={(completionConstraints) => set({ completionConstraints })}
            />
            <Triggers ctx={ctx} triggers={config.triggers} onChange={(triggers) => set({ triggers })} />
            {config.triggers.some(({ enabled }) => enabled) && number('triggerDelayMs', 'triggerDelay', 200, 30_000)}
            {toggle('idleEnabled', 'idle')}
            {config.idleEnabled && (
              <>
                {number('idleDelayMs', 'idleDelay', 200, 30_000)}
                {number('idleCooldownMs', 'idleCooldown', 0, 600_000)}
              </>
            )}
          </>
        )}
      </Group>

      {dialog === 'presets' && <PresetEditor ctx={ctx} onClose={() => setDialog(null)} />}
      {dialog === 'actions' && <ActionEditor ctx={ctx} onClose={() => setDialog(null)} />}
    </div>
  )
}

type NumberKey = { [K in keyof WritingConfig]-?: WritingConfig[K] extends number ? K : never }[keyof WritingConfig]

function Group({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="topos-writing-group">
      <h3>{title}</h3>
      <p className="topos-setting-description">{description}</p>
      {children}
    </section>
  )
}

/** The rules that ask for a completion by themselves. */
function Triggers({
  ctx,
  triggers,
  onChange,
}: {
  ctx: Context
  triggers: readonly Trigger[]
  onChange(triggers: readonly Trigger[]): void
}) {
  const t = useT(ctx)
  const change = (id: string, patch: Partial<Trigger>) =>
    onChange(triggers.map((trigger) => (trigger.id === id ? { ...trigger, ...patch } : trigger)))
  const field = (trigger: Trigger, key: 'pattern' | 'description') => (
    <Draft
      key={trigger[key] ?? ''}
      value={trigger[key] ?? ''}
      // spaces are part of a rule
      parse={(text) => text}
      onChange={(value) => change(trigger.id, { [key]: value })}
    >
      {(draft) => (
        <TextField
          label={t(`writing.settings.rule.${key}`)}
          showLabel={false}
          value={draft.text}
          spellCheck={false}
          onChange={draft.set}
          onBlur={draft.save}
        />
      )}
    </Draft>
  )
  return (
    <div className="topos-writing-rules">
      <div className="topos-writing-list-head">
        <div>
          <div className="topos-setting-label">{t('writing.settings.rules')}</div>
          <p className="topos-setting-description">{t('writing.settings.rules.description')}</p>
        </div>
        <Button
          size="sm"
          icon="plus"
          onClick={() =>
            onChange([...triggers, { id: newId(), type: 'string', pattern: '', enabled: true, acceptMode: 'insert', description: '' }])
          }
        >
          {t('writing.settings.rules.add')}
        </Button>
      </div>
      <table>
        <thead>
          <tr>
            {(['enabled', 'type', 'pattern', 'accept', 'description', 'remove'] as const).map((column) => (
              <th key={column}>{t(`writing.settings.rule.${column}`)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {triggers.map((trigger) => (
            <tr key={trigger.id} data-trigger={trigger.id}>
              <td>
                <Switch
                  label={t('writing.settings.rule.enabled')}
                  checked={trigger.enabled}
                  onChange={(enabled) => change(trigger.id, { enabled })}
                />
              </td>
              <td>
                <Select
                  label={t('writing.settings.rule.type')}
                  value={trigger.type}
                  options={(['string', 'regex'] as const).map((value) => ({ value, label: t(`writing.settings.rule.type.${value}`) }))}
                  onChange={(type) => change(trigger.id, { type })}
                />
              </td>
              <td>{field(trigger, 'pattern')}</td>
              <td>
                <Select
                  label={t('writing.settings.rule.accept')}
                  value={trigger.acceptMode}
                  options={(['insert', 'replace'] as const).map((value) => ({ value, label: t(`writing.settings.rule.accept.${value}`) }))}
                  onChange={(acceptMode) => change(trigger.id, { acceptMode })}
                />
              </td>
              <td>{field(trigger, 'description')}</td>
              <td>
                <Button size="sm" variant="ghost" onClick={() => onChange(triggers.filter(({ id }) => id !== trigger.id))}>
                  {t('writing.list.remove')}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Only what differs from the built-in one is kept, so that the rest goes on following the interface's language. */
function storedPreset(ctx: Context, { id, label, instruction, icon, category }: ResolvedPreset): Preset {
  const builtIn = (part: string) => ctx.i18n.t(`writing.preset.${id}.${part}`)
  return {
    id,
    icon,
    category,
    ...(label !== builtIn('label') && { label }),
    ...(instruction !== builtIn('instruction') && { instruction }),
  }
}

function PresetEditor({ ctx, onClose }: { ctx: Context; onClose(): void }) {
  const t = useT(ctx)
  return (
    <ListEditor<ResolvedPreset>
      ctx={ctx}
      title={t('writing.presets')}
      description={t('writing.settings.presets.description')}
      items={presets(ctx)}
      show={(preset) => ({
        id: preset.id,
        label: preset.label,
        icon: PRESET_ICONS[preset.icon] ?? 'agent',
        group: t(`writing.category.${preset.category}`),
      })}
      create={() => ({ id: newId(), label: '', instruction: '', icon: 'sparkles', category: 'custom' })}
      copy={(preset) => ({ ...preset, id: newId(), label: t('writing.list.copyOf', { name: preset.label }) })}
      complete={({ label, instruction }) => !!label.trim() && !!instruction.trim()}
      moved={(preset, { category }) => ({ ...preset, category })}
      save={(items) => void updateConfig(ctx, { presets: items?.map((preset) => storedPreset(ctx, preset)) })}
      onClose={onClose}
      form={(preset, change) => (
        <>
          <TextField label={t('writing.item.label')} value={preset.label} onChange={(label) => change({ label })} />
          <LongField label={t('writing.item.instruction')} value={preset.instruction} onChange={(instruction) => change({ instruction })} />
          <Labelled label={t('writing.item.category')}>
            <Select
              label={t('writing.item.category')}
              value={preset.category}
              options={PRESET_CATEGORIES.map((value) => ({ value, label: t(`writing.category.${value}`) }))}
              onChange={(category) => change({ category })}
            />
          </Labelled>
          <Labelled label={t('writing.item.icon')}>
            <Select
              label={t('writing.item.icon')}
              value={preset.icon}
              options={Object.keys(PRESET_ICONS).map((value) => ({ value, label: t(`writing.icon.${value}`) }))}
              onChange={(icon) => change({ icon })}
            />
          </Labelled>
        </>
      )}
    />
  )
}

function storedAction(ctx: Context, { id, enabled, label, instruction, mode, askInstruction, fixed }: ResolvedAction): SelectionAction {
  if (fixed) return { id, enabled }
  const builtIn = ctx.i18n.t(`writing.selection.action.${id}`)
  return {
    id,
    enabled,
    mode,
    askInstruction,
    ...(label !== builtIn && { label }),
    ...(instruction !== label && { instruction }),
  }
}

function ActionEditor({ ctx, onClose }: { ctx: Context; onClose(): void }) {
  const t = useT(ctx)
  return (
    <ListEditor<ResolvedAction>
      ctx={ctx}
      title={t('writing.settings.actions')}
      description={t('writing.settings.actions.description')}
      items={selectionActions(ctx)}
      show={(action) => ({
        id: action.id,
        label: action.label,
        note: action.fixed ? t('writing.list.fixed') : t(`writing.item.mode.${action.mode}`),
        fixed: action.fixed,
        shown: action.enabled,
      })}
      create={() => ({ id: newId(), enabled: true, label: '', instruction: '', mode: 'ask', askInstruction: false, fixed: false })}
      copy={(action) => ({ ...action, id: newId(), label: t('writing.list.copyOf', { name: action.label }) })}
      complete={({ label, mode, instruction, askInstruction }) =>
        !!label.trim() && (mode !== 'rewrite' || askInstruction || !!instruction.trim())
      }
      toggle={(action) => ({ ...action, enabled: !action.enabled })}
      save={(items) => void updateConfig(ctx, { selectionActions: items?.map((action) => storedAction(ctx, action)) })}
      onClose={onClose}
      form={(action, change) => (
        <>
          <TextField label={t('writing.item.label')} value={action.label} onChange={(label) => change({ label })} />
          <Labelled label={t('writing.item.mode')} description={t('writing.item.mode.description')}>
            <Select<SelectionMode>
              label={t('writing.item.mode')}
              value={action.mode}
              options={SELECTION_MODES.map((value) => ({ value, label: t(`writing.item.mode.${value}`) }))}
              onChange={(mode) => change({ mode })}
            />
          </Labelled>
          {action.mode === 'rewrite' && (
            <Labelled label={t('writing.item.rewrite')}>
              <SegmentedControl
                label={t('writing.item.rewrite')}
                value={action.askInstruction ? 'ask' : 'preset'}
                options={(['preset', 'ask'] as const).map((value) => ({ value, label: t(`writing.item.rewrite.${value}`) }))}
                onChange={(value) => change({ askInstruction: value === 'ask' })}
              />
            </Labelled>
          )}
          {!(action.mode === 'rewrite' && action.askInstruction) && (
            <LongField
              label={t('writing.item.instruction')}
              value={action.instruction}
              onChange={(instruction) => change({ instruction })}
            />
          )}
        </>
      )}
    />
  )
}

function Labelled({ label, description, children }: { label: string; description?: string; children: ReactNode }) {
  return (
    <div className="topos-field">
      <span className="topos-field-label">{label}</span>
      {children}
      {description && <span className="topos-field-note">{description}</span>}
    </div>
  )
}

function LongField({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) {
  return (
    <label className="topos-field">
      <span className="topos-field-label">{label}</span>
      <textarea className="topos-input" rows={3} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}
