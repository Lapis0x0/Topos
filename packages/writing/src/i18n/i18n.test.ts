import { expect, it } from 'vitest'
import { en } from './en.ts'
import { zh } from './zh.ts'

it('says the same things in both languages', () => {
  expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
  const params = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort()
  for (const key of Object.keys(en)) expect(params(zh[key]!), key).toEqual(params(en[key]!))
})
