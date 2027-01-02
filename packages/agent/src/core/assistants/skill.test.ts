import { expect, it } from 'vitest'
import { parseSkill } from './skill.ts'

const path = 'Topos/skills/review/SKILL.md'

it('reads a skill, by its folder when it has no name', () => {
  expect(parseSkill(path, '---\r\ndescription: Look twice.\r\n---\r\nBody\r\n')).toEqual({
    name: 'review',
    description: 'Look twice.',
    path,
    body: 'Body',
  })
})

it('takes a description with a colon, as many skills have', () => {
  expect(parseSkill(path, '---\nname: paper\ndescription: Review: find claims: then suggest.\n---\n')).toMatchObject({
    name: 'paper',
    description: 'Review: find claims: then suggest.',
  })
})

it('is none without a description', () => {
  expect(parseSkill(path, '---\nname: paper\n---\nBody')).toBeNull()
  expect(parseSkill(path, 'Body')).toBeNull()
})
