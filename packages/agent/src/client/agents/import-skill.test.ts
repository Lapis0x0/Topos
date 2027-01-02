import JSZip from 'jszip'
import { beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { MemoryFileSystem } from '@topos/core/testing'
import { createSkill, importSkills } from './import-skill.ts'

const SKILL = '---\nname: Review\ndescription: Look twice.\n---\nBody'
let ctx: Context
const list = async () => (await ctx.fs.list()).filter(({ kind }) => kind === 'file').map(({ path }) => path)
const zip = async (files: Record<string, string>) => {
  const archive = new JSZip()
  for (const [path, text] of Object.entries(files)) archive.file(path, text)
  return new File([(await archive.generateAsync({ type: 'uint8array' })) as Uint8Array<ArrayBuffer>], 'skills.zip')
}

beforeEach(async () => {
  ctx = new Context()
  await ctx.use(MemoryFileSystem, {})
})

describe('bringing skills into the vault', () => {
  it('takes a single SKILL.md', async () => {
    expect(await importSkills(ctx, new File([SKILL], 'SKILL.md'))).toEqual(['Review'])
    expect(await list()).toEqual(['Topos/skills/Review/SKILL.md'])
  })

  it('takes a zip with all that belongs to a skill, and nothing else in it', async () => {
    const file = await zip({
      'pack/review/SKILL.md': SKILL,
      'pack/review/scripts/a.py': '1',
      'pack/review/../../../evil.md': 'x',
      'pack/review/.hidden': 'x',
      '__MACOSX/pack/review/SKILL.md': 'x',
      'pack/README.md': 'x',
    })
    expect(await importSkills(ctx, file)).toEqual(['Review'])
    expect((await list()).filter((path) => !path.startsWith('Topos/skills/Review/'))).toEqual([])
    expect(await list()).toContain('Topos/skills/Review/scripts/a.py')
  })

  it('refuses what is no skill, and never writes over one', async () => {
    await expect(importSkills(ctx, await zip({ 'a.md': 'x' }))).rejects.toMatchObject({ code: 'none' })
    await expect(importSkills(ctx, new File(['text'], 'SKILL.md'))).rejects.toMatchObject({ code: 'invalid' })
    await createSkill(ctx, 'Review', 'Mine')
    await expect(importSkills(ctx, new File([SKILL], 'SKILL.md'))).rejects.toMatchObject({ code: 'taken' })
  })
})
