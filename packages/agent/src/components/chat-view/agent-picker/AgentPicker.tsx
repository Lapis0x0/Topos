import * as Popover from '@radix-ui/react-popover'
import { DEFAULT_ASSISTANT_ID, findAssistant } from '../../../core/assistants/types.ts'
import { Bot, Check, ChevronRight, Pin, PinOff, Search, Settings } from '../../../platform/icons.tsx'
import { Scope } from '../../../platform/app.ts'
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { useApp } from '../../../contexts/app-context.tsx'
import { useLanguage } from '../../../contexts/language-context.tsx'
import { useSettings } from '../../../contexts/settings-context.tsx'
import {
  CLI_RUNTIME_DESCRIPTORS,
  type CliRuntimeId,
  hasProfiles,
  type CliRuntimeScope,
  type HermesProfile,
  getCliRuntimeDescriptor,
} from '../../../core/cli-runtime/index.ts'
import { YoloPopoverContent } from '../../common/popover/index.ts'

import { AssistantIcon } from './AssistantIcon.tsx'
import { type AgentRef, MAX_PINNED_AGENTS, agentOf, isSameAgentRef, serializeAgentRef, togglePinnedAgent } from './agentRef.ts'

/** As `HERMES_DEFAULT_PROFILE_ID` of the host's `hermes/profiles.ts`. */
const DEFAULT_HERMES_PROFILE_ID = 'default'

/** Keep the model slug, drop the vendor prefix. */
const toModelLabel = (model: string): string => (model.includes('/') ? model.slice(model.lastIndexOf('/') + 1) : model)

type AgentPickerProps = {
  /** 当前正在对话的 Agent，菜单里打勾；新建对话入口不传。 */
  current?: AgentRef
  onPick: (ref: AgentRef) => void
  cliRuntimeScope: CliRuntimeScope
  triggerClassName: string
  triggerContent: ReactNode
  /** 触发按钮的可访问名：只有图标时才需要，有可见文字时不传。 */
  triggerLabel?: string
  align?: 'start' | 'end'
}

/**
 * 整个产品唯一的选 Agent 组件。Hermes 的每个 profile 各算一个 Agent，在 Hermes
 * 行下展开；这台电脑上没装的 CLI 置灰。每行悬停出现图钉，钉住的 Agent 出现在侧边栏「新对话」下方。
 *
 * 选中之后做什么由调用方决定：头部是切换当前对话的 Agent，侧边栏是用它开
 * 一个新对话。
 */
export function AgentPicker({
  current,
  onPick,
  cliRuntimeScope,
  triggerClassName,
  triggerContent,
  triggerLabel,
  align = 'start',
}: AgentPickerProps) {
  const { settings, updateSettings } = useSettings()
  const { t } = useLanguage()
  const app = useApp()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [hermesExpanded, setHermesExpanded] = useState(false)
  const [hermesProfiles, setHermesProfiles] = useState<readonly HermesProfile[]>([])
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  // Esc 走 keymap 并到此为止：只收起菜单，不落到下面关掉所在的弹窗、抽屉
  useEffect(() => {
    if (!open) return
    const scope = new Scope()
    scope.register([], 'Escape', () => {
      setOpen(false)
      return false
    })
    app.keymap.pushScope(scope)
    return () => app.keymap.popScope(scope)
  }, [app, open])

  // Hermes profile 是本机发现的，每次打开重新列一次
  useEffect(() => {
    if (!open) return
    let cancelled = false
    void cliRuntimeScope
      .listHermesProfiles()
      .then((profiles) => {
        if (!cancelled) setHermesProfiles(profiles)
      })
      .catch((error: unknown) => {
        console.error('Failed to list Hermes profiles', error)
      })
    return () => {
      cancelled = true
    }
  }, [cliRuntimeScope, open])

  const installed = useSyncExternalStore(cliRuntimeScope.subscribeToInstallations, cliRuntimeScope.getInstalledRuntimes)
  // 还没查完时都当作装了：先灰一下再亮起来，比点了才发现没装更像坏了
  const isInstalled = (runtimeId: CliRuntimeId) => installed === null || installed.has(runtimeId)

  const { assistants } = useSyncExternalStore(app.assistants.subscribe, app.assistants.getSnapshot)

  const pinned = settings.chatOptions.pinnedAgents ?? []
  const isPinned = (ref: AgentRef) => pinned.includes(serializeAgentRef(ref))
  const pinsFull = pinned.length >= MAX_PINNED_AGENTS

  const togglePin = (ref: AgentRef) => {
    const next = togglePinnedAgent(pinned, ref)
    if (next === pinned) return
    void updateSettings((latest) => ({
      ...latest,
      chatOptions: { ...latest.chatOptions, pinnedAgents: [...next] },
    })).catch((error: unknown) => {
      console.error('Failed to update pinned agents', error)
    })
  }

  const isCurrent = (ref: AgentRef): boolean => current !== undefined && isSameAgentRef(current, ref)

  const pick = (ref: AgentRef) => {
    setOpen(false)
    onPick(ref)
  }

  const normalizedQuery = query.trim().toLowerCase()
  const matches = (label: string) => !normalizedQuery || label.toLowerCase().includes(normalizedQuery)

  const hermesProfileRows =
    hermesProfiles.length > 1
      ? hermesProfiles.filter((profile) => matches(profile.displayName) || matches(t('sidebar.runtimeSelector.hermesLabel', 'Hermes')))
      : []
  // 搜到某个 Hermes profile 时，它所在的 Hermes 行也要留着，profile 挂在它下面
  const cliRows = CLI_RUNTIME_DESCRIPTORS.filter(
    (descriptor) =>
      descriptor.id !== 'topos' &&
      (matches(t(descriptor.labelKey, descriptor.defaultLabel)) || (descriptor.id === 'hermes' && hermesProfileRows.length > 0)),
  )
  const assistantRows = assistants.filter(({ name }) => matches(name))
  // 搜索时 profile 命中就自动展开，不用再点一下
  const showHermesProfiles = hermesProfileRows.length > 0 && (hermesExpanded || normalizedQuery !== '')

  const renderPinButton = (ref: AgentRef, name: string) => {
    const pinnedNow = isPinned(ref)
    if (!pinnedNow && pinsFull) {
      return (
        <button
          type="button"
          className="topos-agent-agent-picker-pin topos-agent-is-disabled"
          aria-disabled="true"
          aria-label={t('chat.agentPicker.pinLimit', 'Up to {count} pinned agents — unpin one first').replace(
            '{count}',
            String(MAX_PINNED_AGENTS),
          )}
          onClick={(event) => event.stopPropagation()}
        >
          <Pin size={13} />
        </button>
      )
    }
    return (
      <button
        type="button"
        className={`topos-agent-agent-picker-pin${pinnedNow ? ' topos-agent-is-pinned' : ''}`}
        aria-pressed={pinnedNow}
        aria-label={(pinnedNow
          ? t('chat.agentPicker.unpin', 'Unpin {name}')
          : t('chat.agentPicker.pin', 'Pin {name} to the sidebar')
        ).replace('{name}', name)}
        onClick={(event) => {
          event.stopPropagation()
          togglePin(ref)
        }}
      >
        {pinnedNow ? (
          <>
            {/* 平时是「已钉住」的标记，悬停这一行时换成「取消钉住」的动作 */}
            <Pin size={13} className="topos-agent-agent-picker-pin-state" />
            <PinOff size={13} className="topos-agent-agent-picker-pin-action" />
          </>
        ) : (
          <Pin size={13} />
        )}
      </button>
    )
  }

  // 第二行只放一样东西：没装时说明没装，Hermes 的 profile 数或某个 profile 的
  // 模型
  const renderMeta = (text: string) => <div className="topos-agent-assistant-selector-item-meta topos-agent-agent-picker-meta">{text}</div>

  const renderRow = ({
    key,
    ref,
    name,
    icon,
    meta,
    trailing,
    onSelect,
    nested,
    disabled,
  }: {
    key: string
    ref: AgentRef | null
    name: string
    icon: ReactNode
    meta?: ReactNode
    trailing?: ReactNode
    onSelect: () => void
    nested?: boolean
    disabled?: boolean
  }) => {
    const active = ref ? isCurrent(ref) : false
    return (
      <li key={key} className={`topos-agent-assistant-selector-row${nested ? ' topos-agent-agent-picker-row--nested' : ''}`}>
        <div
          className={`topos-agent-assistant-selector-item ${active ? 'topos-agent-is-selected' : ''}${disabled ? ' topos-agent-is-disabled' : ''}`}
        >
          <button type="button" className="topos-agent-assistant-selector-item-main" disabled={disabled} onClick={onSelect}>
            <div className="topos-agent-assistant-selector-item-icon">{icon}</div>
            <div className="topos-agent-assistant-selector-item-content">
              <div className="topos-agent-assistant-selector-item-name-row">
                <span className="topos-agent-assistant-selector-item-name">{name}</span>
                {active && <Check size={11} className="topos-agent-assistant-selector-item-check" />}
              </div>
              {meta}
            </div>
          </button>
          <div className="topos-agent-assistant-selector-item-actions">
            {/* 钉住按钮放在最右：它在已钉住的行上常显，悬停时出现的编辑按钮
                排在它左边，图钉的位置就不会随悬停跳动 */}
            {trailing}
            {ref && !disabled ? renderPinButton(ref, name) : null}
          </div>
        </div>
      </li>
    )
  }

  const hermesLabel = t('sidebar.runtimeSelector.hermesLabel', 'Hermes')

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          setQuery('')
          setHermesExpanded(false)
        }
      }}
    >
      <Popover.Trigger asChild>
        <button type="button" ref={triggerRef} className={triggerClassName} data-state={open ? 'open' : 'closed'} aria-label={triggerLabel}>
          {triggerContent}
        </button>
      </Popover.Trigger>

      <YoloPopoverContent
        anchorRef={triggerRef}
        variant="default"
        minWidth={300}
        maxHeight={520}
        align={align}
        className="topos-agent-assistant-selector-content topos-agent-assistant-selector-content--palette topos-agent-agent-picker"
        sideOffset={8}
      >
        <div className="topos-agent-agent-picker-search">
          <Search size={13} />
          <input
            type="search"
            value={query}
            autoFocus
            placeholder={t('chat.agentPicker.search', 'Search agents')}
            aria-label={t('chat.agentPicker.search', 'Search agents')}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <ul className="topos-agent-assistant-selector-list topos-agent-model-select-list topos-agent-scrollbar-autohide">
          {assistantRows.map(({ id, name, description, icon }) => {
            const ref: AgentRef = { kind: 'topos', profileId: id === DEFAULT_ASSISTANT_ID ? undefined : id }
            return renderRow({
              key: serializeAgentRef(ref),
              ref,
              name,
              icon: <AssistantIcon icon={icon} />,
              meta: description ? renderMeta(description) : undefined,
              onSelect: () => pick(ref),
            })
          })}
          {cliRows.flatMap((descriptor) => {
            const name = t(descriptor.labelKey, descriptor.defaultLabel)
            const logo = (
              <img
                className="topos-agent-agent-picker-logo"
                src={descriptor.icon.src}
                alt=""
                draggable={false}
                data-provider={descriptor.icon.provider}
              />
            )
            if (!isInstalled(descriptor.id)) {
              return [
                renderRow({
                  key: descriptor.id,
                  ref: agentOf(descriptor.id),
                  name,
                  icon: logo,
                  meta: renderMeta(t('chat.agentPicker.notInstalled', 'Not installed')),
                  onSelect: () => undefined,
                  disabled: true,
                }),
              ]
            }
            if (!hasProfiles(descriptor.id)) {
              const ref: AgentRef = { kind: 'cli', runtimeId: descriptor.id }
              return [
                renderRow({
                  key: serializeAgentRef(ref),
                  ref,
                  name,
                  icon: logo,
                  onSelect: () => pick(ref),
                }),
              ]
            }
            // Hermes：只有一个 profile 时它就是一个普通 Agent；多个时整行只负责
            // 展开，各 profile 才是可选、可钉住的 Agent。
            if (hermesProfiles.length <= 1) {
              const ref: AgentRef = { kind: 'hermes', profileId: undefined }
              return [
                renderRow({
                  key: serializeAgentRef(ref),
                  ref,
                  name,
                  icon: logo,
                  onSelect: () => pick(ref),
                }),
              ]
            }
            return [
              renderRow({
                key: 'hermes-group',
                ref: null,
                name,
                icon: logo,
                meta: renderMeta(t('chat.agentPicker.profileCount', '{count} profiles').replace('{count}', String(hermesProfiles.length))),
                onSelect: () => setHermesExpanded((value) => !value),
                trailing: (
                  <ChevronRight
                    size={13}
                    className={`topos-agent-agent-picker-expand${showHermesProfiles ? ' topos-agent-is-expanded' : ''}`}
                  />
                ),
              }),
              // 展开的 profile 紧跟在 Hermes 行下面
              ...(showHermesProfiles
                ? hermesProfileRows.map((profile) => {
                    const ref: AgentRef = {
                      kind: 'hermes',
                      profileId: profile.id === DEFAULT_HERMES_PROFILE_ID ? undefined : profile.id,
                    }
                    return renderRow({
                      key: serializeAgentRef(ref),
                      ref,
                      name: `${hermesLabel} · ${profile.displayName}`,
                      icon: <Bot size={14} />,
                      meta: profile.model ? renderMeta(toModelLabel(profile.model)) : undefined,
                      onSelect: () => pick(ref),
                      nested: true,
                    })
                  })
                : []),
            ]
          })}
          {cliRows.length + assistantRows.length === 0 ? (
            <li className="topos-agent-agent-picker-empty">{t('common.noResults', 'No matches found')}</li>
          ) : null}
        </ul>

        <div className="topos-agent-assistant-selector-footer topos-agent-agent-picker-footer">
          <button
            type="button"
            className="topos-agent-assistant-selector-footer-btn"
            onClick={() => {
              setOpen(false)
              app.openSettings()
            }}
          >
            <Settings size={12} />
            <span>{t('settings.assistants.manageAll', 'Manage all…')}</span>
          </button>
        </div>
      </YoloPopoverContent>
    </Popover.Root>
  )
}

/** 触发按钮里「当前 Agent」的图标与名字，头部和其他入口共用。 */
export function useAgentDisplay(
  ref: AgentRef,
  cliRuntimeScope: CliRuntimeScope,
): {
  name: string
  icon: ReactNode
} {
  const { t } = useLanguage()
  const app = useApp()
  const assistants = useSyncExternalStore(app.assistants.subscribe, app.assistants.getSnapshot)
  const hermesProfileId = ref.kind === 'hermes' ? ref.profileId : undefined
  const [hermesProfileName, setHermesProfileName] = useState<string | null>(null)

  // Hermes profile 的显示名只有本机发现才知道；拿不到时退回 profile id
  useEffect(() => {
    setHermesProfileName(null)
    if (!hermesProfileId) return
    let cancelled = false
    void cliRuntimeScope
      .listHermesProfiles()
      .then((profiles) => {
        if (cancelled) return
        const profile = profiles.find((item) => item.id === hermesProfileId)
        setHermesProfileName(profile?.displayName ?? null)
      })
      .catch((error: unknown) => {
        console.error('Failed to list Hermes profiles', error)
      })
    return () => {
      cancelled = true
    }
  }, [cliRuntimeScope, hermesProfileId])

  switch (ref.kind) {
    case 'topos': {
      const { name, icon } = findAssistant(assistants, ref.profileId)
      return { name, icon: <AssistantIcon icon={icon} /> }
    }
    case 'cli':
    case 'hermes': {
      const descriptor = getCliRuntimeDescriptor(ref.kind === 'cli' ? ref.runtimeId : 'hermes')
      const label = t(descriptor.labelKey, descriptor.defaultLabel)
      return {
        name: hermesProfileId ? `${label} · ${hermesProfileName ?? hermesProfileId}` : label,
        icon: (
          <img
            className="topos-agent-agent-picker-logo"
            src={descriptor.icon.src}
            alt=""
            draggable={false}
            data-provider={descriptor.icon.provider}
          />
        ),
      }
    }
  }
}
