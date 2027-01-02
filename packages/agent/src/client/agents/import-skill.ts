import type { Context } from '@topos/cordis'
import { parseSkill, SKILLS_FOLDER } from '../../core/assistants/skill.ts'

const MAX_BYTES = 20 * 1024 * 1024

export class SkillImportError extends Error {
  override name = 'SkillImportError'

  constructor(readonly code: 'none' | 'invalid' | 'taken' | 'large') {
    super(code)
  }
}

/** A name that can be a folder on every system. */
export const folderName = (name: string) =>
  name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/^\.+|\.+$/g, '')
    .trim()

/** Put the skills of a `SKILL.md`, or of a zip with one or more of them, into the vault. Returns their names. */
export async function importSkills(ctx: Context, file: File): Promise<string[]> {
  if (file.size > MAX_BYTES) throw new SkillImportError('large')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const files = /\.zip$/i.test(file.name) ? await unzip(bytes) : new Map([['SKILL.md', bytes]])
  const roots = [...files.keys()].filter((path) => /(^|\/)SKILL\.md$/.test(path)).map((path) => path.slice(0, -'SKILL.md'.length))
  if (roots.length === 0) throw new SkillImportError('none')

  const skills = roots.map((root) => {
    // without a name of its own a skill goes by its folder's
    const folder = root.split('/').at(-2) ?? file.name.replace(/\.[^.]+$/, '')
    const skill = parseSkill(`${folder}/SKILL.md`, new TextDecoder().decode(files.get(`${root}SKILL.md`)))
    const name = skill && folderName(skill.name)
    if (!skill || !name) throw new SkillImportError('invalid')
    return { root, name: skill.name, target: `${SKILLS_FOLDER}/${name}` }
  })
  for (const { target } of skills) if (await ctx.fs.stat(target)) throw new SkillImportError('taken')
  for (const { root, target } of skills) {
    for (const [path, data] of files) if (path.startsWith(root)) await ctx.fs.write(`${target}/${path.slice(root.length)}`, data)
  }
  return skills.map(({ name }) => name)
}

async function unzip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const { default: JSZip } = await import('jszip')
  const files = new Map<string, Uint8Array>()
  let size = 0
  for (const entry of Object.values((await JSZip.loadAsync(bytes)).files)) {
    const parts = entry.name.replaceAll('\\', '/').split('/')
    // what leads out of the folder, and what systems add to archives of their own accord
    if (entry.dir || parts.some((part) => part === '..' || part === '' || part.startsWith('.') || part === '__MACOSX')) continue
    const data = await entry.async('uint8array')
    size += data.length
    if (size > MAX_BYTES) throw new SkillImportError('large')
    files.set(parts.join('/'), data)
  }
  return files
}

/** A skill to begin with, for the person to write. Returns its path. */
export async function createSkill(ctx: Context, name: string, description: string): Promise<string> {
  const folder = `${SKILLS_FOLDER}/${folderName(name)}`
  if (!folderName(name)) throw new SkillImportError('invalid')
  if (await ctx.fs.stat(folder)) throw new SkillImportError('taken')
  const path = `${folder}/SKILL.md`
  await ctx.fs.write(
    path,
    new TextEncoder().encode(`---\nname: ${JSON.stringify(name.trim())}\ndescription: ${JSON.stringify(description)}\n---\n\n`),
  )
  return path
}
