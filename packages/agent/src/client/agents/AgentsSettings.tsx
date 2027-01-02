import { useState, type ReactNode } from 'react'
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { Button, IconButton, Menu, NewTile, NumberField, SettingCard, SettingRow, Switch } from '@topos/ui'
import { NoModels } from '@topos/models/client'
import { AssistantIcon } from '../../components/chat-view/agent-picker/AssistantIcon.tsx'
import { type Assistant, DEFAULT_ASSISTANT_ID } from '../../core/assistants/types.ts'
import { chatIconPath } from '../../platform/icon-paths.ts'
import { AssistantEditor } from './AssistantEditor.tsx'
import { SkillsDialog } from './SkillsDialog.tsx'
import { useAssistantSettings, useMcpServers, useModelGroups, useSkills, useToolGroups } from './state.ts'
import { ToolsDialog } from './ToolsDialog.tsx'

const CHIPS = 20
const NEW: Omit<Assistant, 'id'> = { name: '', systemPrompt: '' }

type Open = { kind: 'tools' } | { kind: 'skills' } | { kind: 'assistant'; assistant: Assistant; isNew?: boolean }

/** Topos's own agent: what all assistants can use, the assistants, and when a conversation is summarized. */
export function AgentsSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const [settings, update] = useAssistantSettings(ctx)
  const { assistants } = settings
  const servers = useMcpServers(ctx)
  const skills = useSkills(ctx) ?? []
  const groups = useToolGroups(ctx, servers)
  const models = useModelGroups(ctx).flatMap((group) => group.models)
  const [open, setOpen] = useState<Open | null>(null)
  const sensors = useSensors(
    // a press that does not move opens the card
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const tools = groups.flatMap((group) => group.tools)
  const usableTools = tools.filter(({ id }) => !settings.disabledTools.includes(id))
  const usableSkills = skills.filter(({ name }) => !settings.disabledSkills.includes(name))
  const connecting = servers?.filter(({ status }) => status === 'connecting').length ?? 0
  const failed = servers?.filter(({ status }) => status === 'failed').length ?? 0

  const create = () => setOpen({ kind: 'assistant', assistant: { ...NEW, id: crypto.randomUUID() }, isNew: true })
  const duplicate = (assistant: Assistant) =>
    void update((current) => {
      const copy = { ...assistant, id: crypto.randomUUID(), name: t('agent.assistants.copyOf', { name: assistant.name }) }
      return {
        ...current,
        assistants: current.assistants.flatMap((known) => (known.id === assistant.id ? [known, copy] : [known])),
      }
    })
  const remove = (assistant: Assistant) =>
    void update((current) => ({ ...current, assistants: current.assistants.filter(({ id }) => id !== assistant.id) }))

  return (
    <div className="topos-agents">
      <NoModels ctx={ctx} />
      <SettingCard title={t('agent.assistants.capabilities')} description={t('agent.assistants.capabilitiesDescription')}>
        <div className="topos-tiles">
          <Capability
            title={t('agent.assistants.tools')}
            count={t('agent.assistants.usable', { count: usableTools.length, total: tools.length })}
            notes={[
              connecting > 0 && t('agent.assistants.mcpConnecting', { count: connecting }),
              failed > 0 && t('agent.assistants.mcpFailed', { count: failed }),
            ]}
            names={usableTools.map(({ label }) => label)}
            action={t('agent.assistants.manageTools')}
            onOpen={() => setOpen({ kind: 'tools' })}
          />
          <Capability
            title={t('agent.assistants.skills')}
            count={t('agent.assistants.usable', { count: usableSkills.length, total: skills.length })}
            names={usableSkills.map(({ name }) => name)}
            action={t('agent.assistants.manageSkills')}
            onOpen={() => setOpen({ kind: 'skills' })}
          />
        </div>
      </SettingCard>

      <SettingCard
        title={t('agent.assistants.title')}
        description={t('agent.assistants.description')}
        action={
          <Button size="sm" variant="primary" onClick={create}>
            {t('agent.assistants.new')}
          </Button>
        }
      >
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id) return
            void update((current) => {
              const at = (id: unknown) => current.assistants.findIndex((assistant) => assistant.id === id)
              return { ...current, assistants: arrayMove(current.assistants, at(active.id), at(over.id)) }
            })
          }}
        >
          <SortableContext items={assistants} strategy={rectSortingStrategy}>
            <div className="topos-tiles">
              {assistants.map((assistant) => {
                const off = new Set([...settings.disabledTools, ...(assistant.disabledTools ?? [])])
                return (
                  <AssistantCard
                    key={assistant.id}
                    ctx={ctx}
                    assistant={assistant}
                    facts={[
                      models.find(({ id }) => id === assistant.modelId)?.name ?? t('agent.assistants.defaultModel'),
                      t('agent.assistants.toolCount', { count: tools.filter(({ id }) => !off.has(id)).length }),
                      t('agent.assistants.skillCount', {
                        count: usableSkills.filter(({ name }) => assistant.skills?.[name]?.enabled !== false).length,
                      }),
                    ]}
                    onOpen={() => setOpen({ kind: 'assistant', assistant })}
                    onDuplicate={() => duplicate(assistant)}
                    onRemove={assistant.id === DEFAULT_ASSISTANT_ID ? undefined : () => remove(assistant)}
                  />
                )
              })}
              <NewTile label={t('agent.assistants.new')} onClick={create} />
            </div>
          </SortableContext>
        </DndContext>
      </SettingCard>

      <SettingCard title={t('agent.assistants.context')}>
        <SettingRow label={t('agent.assistants.compaction')} description={t('agent.assistants.compactionDescription')}>
          <Switch
            label={t('agent.assistants.compaction')}
            checked={settings.compaction.enabled}
            onChange={(enabled) => void update((current) => ({ ...current, compaction: { ...current.compaction, enabled } }))}
          />
        </SettingRow>
        {settings.compaction.enabled && (
          <SettingRow label={t('agent.assistants.threshold')} description={t('agent.assistants.thresholdDescription')}>
            <NumberField
              label={t('agent.assistants.threshold')}
              value={Math.round(settings.compaction.threshold * 100)}
              min={10}
              max={95}
              unit="%"
              onChange={(percent) =>
                void update((current) => ({ ...current, compaction: { ...current.compaction, threshold: percent / 100 } }))
              }
            />
          </SettingRow>
        )}
      </SettingCard>

      {open?.kind === 'tools' && <ToolsDialog ctx={ctx} onClose={() => setOpen(null)} />}
      {open?.kind === 'skills' && <SkillsDialog ctx={ctx} onClose={() => setOpen(null)} />}
      {open?.kind === 'assistant' && (
        <AssistantEditor ctx={ctx} assistant={open.assistant} isNew={open.isNew} onClose={() => setOpen(null)} />
      )}
    </div>
  )
}

function Capability({
  title,
  count,
  notes = [],
  names,
  action,
  onOpen,
}: {
  title: string
  count: string
  notes?: (string | false)[]
  names: string[]
  action: string
  onOpen(): void
}) {
  return (
    <article className="topos-tile">
      <div className="topos-list-head">
        <h4 className="topos-setting-label">{title}</h4>
        <Button size="sm" onClick={onOpen}>
          {action}
        </Button>
      </div>
      <div className="topos-setting-description">{[count, ...notes].filter(Boolean).join(' · ')}</div>
      {names.length > 0 && (
        <div className="topos-agents-chips">
          {names.slice(0, CHIPS).map((name, index) => (
            <span key={index} className="topos-agents-chip">
              {name}
            </span>
          ))}
          {names.length > CHIPS && <span className="topos-agents-chip">+{names.length - CHIPS}</span>}
        </div>
      )}
    </article>
  )
}

function AssistantCard({
  ctx,
  assistant,
  facts,
  onOpen,
  onDuplicate,
  onRemove,
}: {
  ctx: Context
  assistant: Assistant
  facts: ReactNode[]
  onOpen(): void
  onDuplicate(): void
  /** Left out for the one that is always there. */
  onRemove?: () => void
}) {
  const t = useT(ctx)
  const [menu, setMenu] = useState<Element | null>(null)
  const { setNodeRef, listeners, attributes, transform, transition, isDragging } = useSortable({ id: assistant.id })
  return (
    <article
      ref={setNodeRef}
      className="topos-tile topos-agents-card"
      data-dragging={isDragging || undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...listeners}
    >
      {/* the whole card opens it; its menu lies above this button */}
      <button
        type="button"
        className="topos-agents-card-open"
        {...attributes}
        aria-label={t('agent.assistants.edit', { name: assistant.name })}
        onClick={onOpen}
      />
      <div className="topos-agents-avatar">
        <AssistantIcon icon={assistant.icon} />
      </div>
      <div className="topos-agents-card-text">
        <div className="topos-list-row-title">{assistant.name}</div>
        {assistant.description && <div className="topos-agents-card-description">{assistant.description}</div>}
      </div>
      <IconButton
        icon="more"
        size="sm"
        label={t('agent.assistants.more', { name: assistant.name })}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
        onClick={(event) => setMenu(event.currentTarget)}
      />
      <div className="topos-agents-card-facts">{facts.join(' · ')}</div>
      {menu && (
        <Menu
          label={assistant.name}
          at={menu}
          onClose={() => setMenu(null)}
          entries={[
            { id: 'duplicate', label: t('agent.assistants.duplicate'), icon: { path: chatIconPath('copy')! }, run: onDuplicate },
            ...(onRemove
              ? [
                  {
                    id: 'remove',
                    label: t('agent.assistants.remove'),
                    icon: 'trash' as const,
                    danger: true,
                    confirm: t('agent.assistants.removeConfirm'),
                    run: onRemove,
                  },
                ]
              : []),
          ]}
        />
      )}
    </article>
  )
}
