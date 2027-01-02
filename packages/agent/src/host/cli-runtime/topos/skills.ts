import type { FileSystem } from '@topos/core/host'
import { parseSkill, type Skill, SKILLS_FOLDER } from '../../../core/assistants/skill.ts'
import type { Assistant, AssistantSettings, SkillLoadMode } from '../../../core/assistants/types.ts'

/** Every skill of the vault, by name. One that cannot be read is left out. */
export async function loadSkills(fs: FileSystem): Promise<Skill[]> {
  const files = (await fs.list(SKILLS_FOLDER)).filter(({ kind, path }) => kind === 'file' && path.endsWith('/SKILL.md'))
  const skills = await Promise.all(files.map(async ({ path }) => parseSkill(path, new TextDecoder().decode(await fs.read(path)))))
  const byName = new Map<string, Skill>()
  for (const skill of skills) if (skill && !byName.has(skill.name)) byName.set(skill.name, skill)
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export interface EnabledSkill extends Skill {
  loadMode: SkillLoadMode
}

export const enabledSkills = (skills: readonly Skill[], assistant: Assistant, settings: AssistantSettings): EnabledSkill[] =>
  skills.flatMap((skill) => {
    const own = assistant.skills?.[skill.name]
    if (settings.disabledSkills.includes(skill.name) || own?.enabled === false) return []
    return [{ ...skill, loadMode: own?.loadMode ?? 'lazy' }]
  })
