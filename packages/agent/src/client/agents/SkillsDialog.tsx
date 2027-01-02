import { useRef } from 'react'
import type { Context } from '@topos/cordis'
import { deletePaths, useT } from '@topos/core/client'
import { Button, Dialog, IconButton, Switch } from '@topos/ui'
import { SKILLS_FOLDER } from '../../core/assistants/skill.ts'
import { createSkill, importSkills, SkillImportError } from './import-skill.ts'
import { ListRow } from './parts.tsx'
import { toggled, useAssistantSettings, useSkills } from './state.ts'

/** The skills of the vault: notes in folders of their own, which assistants read when a task asks for it. */
export function SkillsDialog({ ctx, onClose }: { ctx: Context; onClose(): void }) {
  const t = useT(ctx)
  const [{ disabledSkills }, update] = useAssistantSettings(ctx)
  const skills = useSkills(ctx)
  const picker = useRef<HTMLInputElement>(null)

  const attempt = async (work: () => Promise<void>) => {
    try {
      await work()
    } catch (error) {
      const message = error instanceof SkillImportError ? t(`agent.skills.error.${error.code}`) : (error as Error).message
      ctx.notifications.show({ message, tone: 'danger' })
    }
  }
  const open = (path: string) => {
    onClose()
    ctx.workspace.open(path, { newTab: true })
  }
  const create = () =>
    attempt(async () => {
      const name = await ctx.dialogs.prompt({ title: t('agent.skills.namePrompt'), confirmLabel: t('agent.skills.create') })
      if (name?.trim()) open(await createSkill(ctx, name, t('agent.skills.newDescription')))
    })

  return (
    <Dialog
      width="wide"
      title={t('agent.assistants.manageSkills')}
      onClose={onClose}
      actions={
        <Button variant="primary" onClick={onClose}>
          {t('agent.assistants.done')}
        </Button>
      }
    >
      <p className="topos-setting-description">{t('agent.skills.description', { path: SKILLS_FOLDER })}</p>
      <div className="topos-agents-buttons">
        <Button size="sm" icon="plus" onClick={() => void create()}>
          {t('agent.skills.new')}
        </Button>
        <Button size="sm" onClick={() => picker.current!.click()}>
          {t('agent.skills.import')}
        </Button>
        <input
          ref={picker}
          type="file"
          accept=".md,.zip"
          hidden
          aria-label={t('agent.skills.import')}
          onChange={({ target }) => {
            const [file] = target.files ?? []
            target.value = ''
            if (file)
              void attempt(async () => {
                const names = await importSkills(ctx, file)
                ctx.notifications.show({ message: t('agent.skills.imported', { names: names.join(', ') }) })
              })
          }}
        />
      </div>
      <ul className="topos-agents-list">
        {skills?.map(({ name, description, path = '' }) => (
          <ListRow key={name} title={name} description={description} note={path}>
            <IconButton icon="pencil" size="sm" label={t('agent.skills.open', { name })} onClick={() => open(path)} />
            <IconButton
              icon="trash"
              size="sm"
              label={t('agent.skills.remove', { name })}
              onClick={() => void deletePaths(ctx, [path.slice(0, path.lastIndexOf('/'))])}
            />
            <Switch
              label={name}
              checked={!disabledSkills.includes(name)}
              onChange={(enabled) =>
                void update((current) => ({ ...current, disabledSkills: toggled(current.disabledSkills, name, !enabled) }))
              }
            />
          </ListRow>
        ))}
      </ul>
      {skills?.length === 0 && <p className="topos-agents-empty">{t('agent.skills.none', { path: SKILLS_FOLDER })}</p>}
    </Dialog>
  )
}
