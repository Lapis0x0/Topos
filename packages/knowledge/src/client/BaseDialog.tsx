import { useMemo, useState } from 'react'
import { Button, Dialog, TextField } from '@topos/ui'
import { SettingRow, useObservable } from '@topos/core/client'
import { rulesFromScope, scopeFromRules } from '../domain/scopeRules.ts'
import type { KnowledgeBase } from '../domain/types.ts'
import { ScopeEditor, scopeText } from './ScopeEditor.tsx'
import { useKnowledge, type Knowledge } from './service.ts'

/** Name, description and scope of a knowledge base; a new one when `base` is absent. */
export function BaseDialog({ knowledge, base, onClose }: { knowledge: Knowledge; base?: KnowledgeBase; onClose(): void }) {
  const { ctx, t, settings } = useKnowledge(knowledge)
  const [name, setName] = useState(base?.name ?? '')
  const [description, setDescription] = useState(base?.description ?? '')
  const [scope, setScope] = useState({ include: base?.include ?? [], exclude: base?.exclude ?? [] })
  const [error, setError] = useState<string>()
  const [editing, setEditing] = useState(false)
  const entries = useObservable(ctx.vault.entries)
  const rules = rulesFromScope(scope)
  const { folders, files } = useMemo(
    () => ({
      folders: entries.filter((entry) => entry.kind === 'directory').map((entry) => entry.path),
      files: entries
        .filter((entry) => entry.kind === 'file' && (entry.path.endsWith('.md') || (settings.indexPdf && entry.path.endsWith('.pdf'))))
        .map((entry) => entry.path),
    }),
    [entries, settings.indexPdf],
  )

  const save = async () => {
    const trimmed = name.trim()
    if (!trimmed) return setError(t('nameRequired'))
    if (settings.knowledgeBases.some((other) => other.id !== base?.id && other.name.toLowerCase() === trimmed.toLowerCase())) {
      return setError(t('nameDuplicate'))
    }
    const next = { id: base?.id ?? crypto.randomUUID(), name: trimmed, description: description.trim(), ...scope }
    await knowledge.update({
      knowledgeBases: base
        ? settings.knowledgeBases.map((other) => (other.id === base.id ? next : other))
        : [...settings.knowledgeBases, next],
    })
    onClose()
  }

  return (
    <>
      <Dialog
        title={base ? t('editTitle', { name: base.name }) : t('createTitle')}
        width="wide"
        onClose={onClose}
        actions={
          <>
            <Button onClick={onClose}>{t('cancel')}</Button>
            <Button variant="primary" onClick={() => void save()}>
              {t('save')}
            </Button>
          </>
        }
      >
        <TextField
          label={t('fieldName')}
          description={t('fieldNameDesc')}
          error={error}
          value={name}
          onChange={(value) => {
            setName(value)
            setError(undefined)
          }}
        />
        <label className="topos-field">
          <span className="topos-field-label">{t('fieldDescription')}</span>
          <textarea
            className="topos-input topos-knowledge-textarea"
            value={description}
            placeholder={t('fieldDescriptionPlaceholder')}
            onChange={(event) => setDescription(event.target.value)}
          />
          <span className="topos-field-note">{t('fieldDescriptionDesc')}</span>
        </label>
        <SettingRow label={t('scopeTitle')} description={`${t('scopeDesc')} ${scopeText(t, rules)}`}>
          <Button size="sm" onClick={() => setEditing(true)}>
            {t('edit')}
          </Button>
        </SettingRow>
      </Dialog>
      {editing && (
        <ScopeEditor
          t={t}
          folders={folders}
          files={files}
          rules={rules}
          onClose={() => setEditing(false)}
          onSave={(next) => {
            setScope(scopeFromRules(next))
            setEditing(false)
          }}
        />
      )}
    </>
  )
}
