import { parse } from 'yaml'

/** Where the vault's skills are, each in a folder of its own with a `SKILL.md`. Notes like any other. */
export const SKILLS_FOLDER = 'Topos/skills'

export interface Skill {
  name: string
  description: string
  /** Of its `SKILL.md`, in the vault. */
  path: string
  body: string
}

/** `null` for what is not a skill: without a description nobody knows when to use it. */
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
