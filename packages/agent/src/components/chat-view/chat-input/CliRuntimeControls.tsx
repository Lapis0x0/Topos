import { Button } from '@topos/ui'

import { useApp } from '../../../contexts/app-context.tsx'
import { useLanguage } from '../../../contexts/language-context.tsx'
import {
  type CliRuntimeConfiguration,
  type CliRuntimeId,
  type CliRuntimeModel,
  getCliRuntimeDescriptor,
} from '../../../core/cli-runtime/index.ts'
import { type ReasoningLevel, isReasoningLevelString } from '../../../types/reasoning.ts'

import { ModelSelect } from './ModelSelect.tsx'
import { ReasoningSelect } from './ReasoningSelect.tsx'

const LOADING_VALUE = '__cli_loading__'

/**
 * CLI 会话当前实际使用的模型：会话配置里选中的那个，没选就是 CLI 自报的
 * 默认模型。配置还没加载时用上次缓存的模型列表。输入框的模型选择器和对话
 * 顶部栏的 Agent 胶囊都按这个口径显示。
 */
export function resolveCliSelectedModel(
  configuration: CliRuntimeConfiguration | null,
  cachedModels: readonly CliRuntimeModel[] = [],
): { models: readonly CliRuntimeModel[]; selected: CliRuntimeModel | null } {
  const models = configuration?.models.length ? configuration.models : cachedModels
  const selected =
    models.find((model) => model.id === configuration?.modelId) ?? models.find((model) => model.isDefault) ?? models[0] ?? null
  return { models, selected }
}

type CliRuntimeControlsProps = {
  configuration: CliRuntimeConfiguration | null
  cachedModels?: readonly CliRuntimeModel[]
  runtimeId: CliRuntimeId
  disabled?: boolean
  onModelChange: (modelId: string | null) => void
  onReasoningEffortChange: (effort: string | null) => void
  /** The runtime's explicit default model; `null` follows the CLI's config. */
  defaultModelId?: string | null
  onToggleDefaultModel?: (modelId: string) => void
}

export function CliRuntimeControls({
  configuration,
  cachedModels = [],
  runtimeId,
  disabled = false,
  onModelChange,
  onReasoningEffortChange,
  defaultModelId = null,
  onToggleDefaultModel,
}: CliRuntimeControlsProps) {
  const { t } = useLanguage()
  const app = useApp()
  const { models, selected: selectedModel } = resolveCliSelectedModel(configuration, cachedModels)
  const descriptor = getCliRuntimeDescriptor(runtimeId)
  const providerName = t(descriptor.labelKey, descriptor.defaultLabel)
  const providerLabel = providerName.toUpperCase()
  const defaultModelLabel = t('chat.cliControls.defaultModel', '{provider} default model').replace('{provider}', providerName)
  const efforts = selectedModel?.reasoningEfforts ?? []
  const reasoningLevels: ReasoningLevel[] = [
    'auto',
    ...efforts
      .map((effort) => effort.id)
      .filter(isReasoningLevelString)
      .filter((effort) => effort !== 'auto' && effort !== 'off'),
  ]
  const currentReasoningLevel = isReasoningLevelString(configuration?.reasoningEffort ?? '')
    ? (configuration?.reasoningEffort as ReasoningLevel)
    : 'auto'
  if (runtimeId === 'topos' && configuration && models.length === 0) {
    return (
      <div className="topos-agent-cli-runtime-controls">
        <Button size="sm" variant="ghost" onClick={() => app.openSettings('models')}>
          {t('chat.cliControls.setUpModel')}
        </Button>
      </div>
    )
  }
  return (
    <div className="topos-agent-cli-runtime-controls">
      <ModelSelect
        modelId={selectedModel?.id ?? LOADING_VALUE}
        disabled={disabled || !configuration || models.length === 0}
        options={
          models.length > 0
            ? models.map((model) => ({
                id: model.id,
                label: model.label,
                group: model.group ?? providerLabel,
              }))
            : [
                {
                  id: LOADING_VALUE,
                  label: defaultModelLabel,
                  group: providerLabel,
                },
              ]
        }
        onChange={onModelChange}
        defaultOption={
          onToggleDefaultModel && models.length > 0
            ? {
                id: defaultModelId,
                onToggle: onToggleDefaultModel,
                badgeLabel: t('chat.cliControls.defaultBadge', 'Default'),
                setLabel: t('chat.cliControls.setAsDefault', 'Set as default'),
                removeLabel: t('chat.cliControls.removeDefault', 'Remove default'),
              }
            : undefined
        }
        align="center"
        sideOffset={8}
        popover={{
          variant: 'default',
          minWidth: 240,
          maxWidth: 320,
          maxHeight: 560,
        }}
      />
      {reasoningLevels.length > 1 ? (
        <ReasoningSelect
          value={currentReasoningLevel}
          levels={reasoningLevels}
          disabled={disabled || !configuration}
          onChange={(value) => onReasoningEffortChange(value === 'auto' ? null : value)}
          side="top"
          align="center"
          sideOffset={8}
        />
      ) : null}
    </div>
  )
}
