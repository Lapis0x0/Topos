import type { FileSystem } from '@topos/core/host'
import { parse } from 'yaml'
import type { Assistant, AssistantSettings, SkillLoadMode } from '../../../core/assistants/types.ts'

/** Where the vault's skills are, each in a folder of its own with a `SKILL.md`. Notes like any other. */
export const SKILLS_FOLDER = 'Topos/skills'

export interface Skill {
  name: string
  description: string
  /** Of its `SKILL.md`, in the vault. */
  path: string
  body: string
}

/** Every skill of the vault, by name. One that cannot be read is left out. */
export async function loadSkills(fs: FileSystem): Promise<Skill[]> {
  const files = (await fs.list(SKILLS_FOLDER)).filter(({ kind, path }) => kind === 'file' && path.endsWith('/SKILL.md'))
  const skills = await Promise.all(files.map(async ({ path }) => parseSkill(path, new TextDecoder().decode(await fs.read(path)))))
  const byName = new Map<string, Skill>()
  for (const skill of skills) if (skill && !byName.has(skill.name)) byName.set(skill.name, skill)
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function parseSkill(path: string, text: string): Skill | null {
  const [, head, body] = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/.exec(text) ?? []
  if (head === undefined) return null
  try {
    const { name, description } = (parse(head) ?? {}) as Record<string, unknown>
    if (typeof description !== 'string' || !description.trim()) return null
    const folder = path.split('/').at(-2)!
    return {
      name: typeof name === 'string' && name.trim() ? name.trim() : folder,
      description: description.trim(),
      path,
      body: (body ?? '').trim(),
    }
  } catch {
    return null
  }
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
