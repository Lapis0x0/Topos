import type { SettingsContextType } from '../../contexts/settings-context.tsx'
import type { Translate } from '../../contexts/language-context.tsx'
import type { CliRuntimeId } from '../../core/cli-runtime/types.ts'
import type { App } from '../../platform/app.ts'
import { openAcknowledgement } from './AcknowledgementModal.tsx'

/** Before everything is approved by itself for the first time, the person is told what that means. */
export function confirmFullAccess({
  app,
  t,
  settings,
  updateSettings,
  runtimeId,
  onConfirm,
}: SettingsContextType & { app: App; t: Translate; runtimeId: CliRuntimeId; onConfirm(): void }): void {
  if (settings.chatOptions.fullAccessWarningConfirmed) return onConfirm()
  openAcknowledgement(app, {
    title: t('chatMode.fullAccessWarning.title', 'Please confirm before enabling YOLO Mode'),
    messages: [
      t(
        'chatMode.fullAccessWarning.description',
        'YOLO Mode auto-approves all tool calls, including file edits and terminal commands. Review the risks before continuing:',
      ),
    ],
    items: [
      runtimeId === 'topos'
        ? t('chatMode.fullAccessWarning.everything', 'Everything runs without asking: file changes, commands and the tools of MCP servers.')
        : t('chatMode.fullAccessWarning.permission', 'Tools run without per-call approval. Dangerous command prefixes are still blocked.'),
      t('chatMode.fullAccessWarning.cost', 'Autonomous runs may consume significant model resources and incur higher costs.'),
      t('chatMode.fullAccessWarning.backup', 'Back up important content in advance to avoid unintended changes.'),
    ],
    checkboxLabel: t('chatMode.fullAccessWarning.checkbox', 'I understand the risks above and accept responsibility for proceeding'),
    cancelText: t('chatMode.fullAccessWarning.cancel', 'Cancel'),
    confirmText: t('chatMode.fullAccessWarning.confirm', 'Continue with YOLO Mode'),
    confirmTone: 'warning',
    onConfirm: () => {
      onConfirm()
      void updateSettings((current) => ({
        ...current,
        chatOptions: { ...current.chatOptions, fullAccessWarningConfirmed: true },
      })).catch((error: unknown) => {
        console.error('Failed to persist YOLO warning confirmation', error)
      })
    },
  })
}
