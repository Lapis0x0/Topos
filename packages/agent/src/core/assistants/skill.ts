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
  const { name, description } = readHead(head)
  if (typeof description !== 'string' || !description.trim()) return null
  const folder = path.split('/').at(-2)!
  return {
    name: typeof name === 'string' && name.trim() ? name.trim() : folder,
    description: description.trim(),
    path,
    body: (body ?? '').trim(),
  }
}

/** People write colons in descriptions, which YAML does not take: then it is read line by line. */
function readHead(head: string): Record<string, unknown> {
  try {
    return (parse(head) ?? {}) as Record<string, unknown>
  } catch {
    return Object.fromEntries([...head.matchAll(/^(name|description):[ \t]*(.+)$/gm)].map(([, key, text]) => [key!, text!.trim()]))
  }
}
