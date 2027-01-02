import { useState } from 'react'
import type { Context } from '@topos/cordis'
import { SettingRow, useT } from '@topos/core/client'
import { Button, Dialog, IconButton, SegmentedControl, Switch, TextField } from '@topos/ui'
import { AssistantIcon } from '../../components/chat-view/agent-picker/AssistantIcon.tsx'
import type { Assistant, SkillLoadMode } from '../../core/assistants/types.ts'
import { chatIconPath } from '../../platform/icon-paths.ts'
import { IconPicker } from './IconPicker.tsx'
import { ListRow, Select, TextArea } from './parts.tsx'
import { matches, toggled, useAssistantSettings, useMcpServers, useModelGroups, useSkills, useToolGroups } from './state.ts'

const TABS = ['profile', 'tools', 'skills'] as const
type Tab = (typeof TABS)[number]

/** One assistant, changed as a whole: nothing is kept before the person says so. */
export function AssistantEditor({
  ctx,
  assistant,
  isNew,
  onClose,
}: {
  ctx: Context
  assistant: Assistant
  isNew?: boolean
  onClose(): void
}) {
  const t = useT(ctx)
  const [, update] = useAssistantSettings(ctx)
  const [draft, setDraft] = useState(assistant)
  const [tab, setTab] = useState<Tab>('profile')
  const change = (patch: Partial<Assistant>) => setDraft((current) => ({ ...current, ...patch }))

  const save = async () => {
    const next = { ...draft, name: draft.name.trim() }
    const kept = await update((current) => ({
      ...current,
      assistants: isNew ? [...current.assistants, next] : current.assistants.map((known) => (known.id === next.id ? next : known)),
    }))
    if (kept) onClose()
  }
  const leave = async () => {
    if (draft !== assistant && JSON.stringify(draft) !== JSON.stringify(assistant)) {
      const sure = await ctx.dialogs.confirm({
        title: t('agent.assistants.discardTitle'),
        confirmLabel: t('agent.assistants.discard'),
        danger: true,
      })
      if (!sure) return
    }
    onClose()
  }

  return (
    <Dialog
      width="wide"
      title={isNew ? t('agent.assistants.new') : t('agent.assistants.edit', { name: assistant.name })}
      onClose={() => void leave()}
      actions={
        <>
          <Button variant="ghost" onClick={() => void leave()}>
            {t('agent.assistants.cancel')}
          </Button>
          <Button variant="primary" disabled={!draft.name.trim()} onClick={() => void save()}>
            {t('agent.assistants.save')}
          </Button>
        </>
      }
    >
      <SegmentedControl
        label={t('agent.assistants.parts')}
        value={tab}
        options={TABS.map((value) => ({ value, label: t(`agent.assistants.tab.${value}`) }))}
        onChange={(value) => setTab(value)}
      />
      <div className="topos-agents-editor">
        {tab === 'profile' && <Profile ctx={ctx} draft={draft} change={change} />}
        {tab === 'tools' && <Tools ctx={ctx} draft={draft} change={change} />}
        {tab === 'skills' && <Skills ctx={ctx} draft={draft} change={change} />}
      </div>
    </Dialog>
  )
}

interface PartProps {
  ctx: Context
  draft: Assistant
  change(patch: Partial<Assistant>): void
}

function Profile({ ctx, draft, change }: PartProps) {
  const t = useT(ctx)
  const models = useModelGroups(ctx).flatMap(({ name, models }) => models.map(({ id, name: label }) => ({ value: id, label, group: name })))
  const [picking, setPicking] = useState(false)
  const [large, setLarge] = useState(false)
  const prompt = {
    label: t('agent.assistants.systemPrompt'),
    description: t('agent.assistants.systemPromptDescription'),
    placeholder: t('agent.assistants.systemPromptPlaceholder'),
    value: draft.systemPrompt,
    onChange: (systemPrompt: string) => change({ systemPrompt }),
  }
  const switches = [
    ['includeCurrentFile', draft.includeCurrentFile !== false],
    ['includeTime', draft.includeTime !== false],
    ['projectInstructions', draft.projectInstructions === true],
  ] as const
  return (
    <>
      <SettingRow label={t('agent.assistants.name')}>
        <TextField label={t('agent.assistants.name')} showLabel={false} value={draft.name} onChange={(name) => change({ name })} />
      </SettingRow>
      <SettingRow label={t('agent.assistants.about')} description={t('agent.assistants.aboutDescription')}>
        <TextField
          label={t('agent.assistants.about')}
          showLabel={false}
          value={draft.description ?? ''}
          onChange={(description) => change({ description })}
        />
      </SettingRow>
      <SettingRow label={t('agent.assistants.icon')}>
        <span className="topos-agents-icon-choice">
          <span className="topos-agents-avatar">
            <AssistantIcon icon={draft.icon} />
          </span>
          <Button size="sm" onClick={() => setPicking(true)}>
            {t('agent.assistants.chooseIcon')}
          </Button>
        </span>
      </SettingRow>
      <SettingRow label={t('agent.assistants.model')} description={t('agent.assistants.modelDescription')}>
        <Select
          label={t('agent.assistants.model')}
          value={draft.modelId ?? ''}
          options={[
            { value: '', label: t('agent.assistants.defaultModel') },
            // one that is switched off or gone is still what was chosen
            ...(draft.modelId && !models.some(({ value }) => value === draft.modelId)
              ? [{ value: draft.modelId, label: t('agent.assistants.modelGone', { model: draft.modelId }) }]
              : []),
            ...models,
          ]}
          onChange={(modelId) => change({ modelId: modelId || undefined })}
        />
      </SettingRow>
      <TextArea
        {...prompt}
        rows={8}
        actions={
          <IconButton
            icon={{ path: chatIconPath('maximize-2')! }}
            size="sm"
            label={t('agent.assistants.enlarge')}
            onClick={() => setLarge(true)}
          />
        }
      />
      {switches.map(([key, checked]) => (
        <SettingRow key={key} label={t(`agent.assistants.${key}`)} description={t(`agent.assistants.${key}Description`)}>
          <Switch label={t(`agent.assistants.${key}`)} checked={checked} onChange={(on) => change({ [key]: on })} />
        </SettingRow>
      ))}
      {picking && (
        <IconPicker
          ctx={ctx}
          icon={draft.icon}
          onChoose={(icon) => {
            change({ icon })
            setPicking(false)
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {large && (
        <Dialog
          width="wide"
          title={prompt.label}
          onClose={() => setLarge(false)}
          actions={
            <Button variant="primary" onClick={() => setLarge(false)}>
              {t('agent.assistants.done')}
            </Button>
          }
        >
          <TextArea {...prompt} label={prompt.description} description={undefined} rows={22} />
        </Dialog>
      )}
    </>
  )
}

function Tools({ ctx, draft, change }: PartProps) {
  const t = useT(ctx)
  const [{ disabledTools }] = useAssistantSettings(ctx)
  const [query, setQuery] = useState('')
  const off = draft.disabledTools ?? []
  const groups = useToolGroups(ctx, useMcpServers(ctx))
    .map((group) => ({
      ...group,
      tools: group.tools.filter(
        ({ id, label, description }) => !disabledTools.includes(id) && matches(query, group.title, label, id, description),
      ),
    }))
    .filter(({ tools }) => tools.length > 0)
  return (
    <>
      <p className="topos-setting-description">{t('agent.assistants.toolsHint')}</p>
      <TextField
        label={t('agent.assistants.search')}
        showLabel={false}
        placeholder={t('agent.assistants.search')}
        value={query}
        onChange={setQuery}
      />
      {groups.map(({ key, title, tools }) => {
        const on = tools.filter(({ id }) => !off.includes(id))
        const setAll = (enabled: boolean) =>
          change({ disabledTools: tools.reduce((list, { id }) => toggled(list, id, !enabled), off as string[]) })
        return (
          <section key={key}>
            <div className="topos-agents-heading-row">
              <h4 className="topos-agents-capability-title">
                {title}
                <span className="topos-agents-count">
                  {on.length} / {tools.length}
                </span>
              </h4>
              <Button size="sm" variant="ghost" onClick={() => setAll(on.length < tools.length)}>
                {on.length < tools.length ? t('agent.assistants.allOn') : t('agent.assistants.allOff')}
              </Button>
            </div>
            <ul className="topos-agents-list">
              {tools.map(({ id, label, description }) => (
                <ListRow key={id} title={label} description={description}>
                  <Switch
                    label={label}
                    checked={!off.includes(id)}
                    onChange={(enabled) => change({ disabledTools: toggled(off, id, !enabled) })}
                  />
                </ListRow>
              ))}
            </ul>
          </section>
        )
      })}
      {groups.length === 0 && <p className="topos-agents-empty">{t('agent.assistants.nothingFound')}</p>}
    </>
  )
}

function Skills({ ctx, draft, change }: PartProps) {
  const t = useT(ctx)
  const [{ disabledSkills }] = useAssistantSettings(ctx)
  const [query, setQuery] = useState('')
  const all = (useSkills(ctx) ?? []).filter(({ name }) => !disabledSkills.includes(name))
  const shown = all.filter(({ name, description }) => matches(query, name, description))
  const set = (name: string, patch: { enabled?: boolean; loadMode?: SkillLoadMode }) =>
    change({ skills: { ...draft.skills, [name]: { ...draft.skills?.[name], ...patch } } })
  if (all.length === 0) return <p className="topos-agents-empty">{t('agent.assistants.noSkillsUsable')}</p>
  return (
    <>
      <p className="topos-setting-description">{t('agent.assistants.skillsHint')}</p>
      <TextField
        label={t('agent.assistants.search')}
        showLabel={false}
        placeholder={t('agent.assistants.search')}
        value={query}
        onChange={setQuery}
      />
      <ul className="topos-agents-list">
        {shown.map(({ name, description }) => {
          const { enabled = true, loadMode = 'lazy' } = draft.skills?.[name] ?? {}
          return (
            <ListRow key={name} title={name} description={description}>
              {enabled && (
                <Select
                  label={t('agent.assistants.loadMode', { name })}
                  value={loadMode}
                  options={(['lazy', 'always'] as const).map((value) => ({ value, label: t(`agent.assistants.loadMode.${value}`) }))}
                  onChange={(value) => set(name, { loadMode: value as SkillLoadMode })}
                />
              )}
              <Switch label={name} checked={enabled} onChange={(on) => set(name, { enabled: on })} />
            </ListRow>
          )
        })}
      </ul>
      {shown.length === 0 && <p className="topos-agents-empty">{t('agent.assistants.nothingFound')}</p>}
    </>
  )
}
