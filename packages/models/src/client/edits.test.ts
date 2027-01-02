import { expect, it } from 'vitest'
import { readModelsConfig, type ModelsConfig } from '../shared/index.ts'
import { chatModelReplaced, isChosen, movedWithin, providerRemoved } from './edits.ts'

const provider = (id: string) => ({ id, name: id, preset: 'custom', api: 'openai-compatible', baseUrl: 'http://127.0.0.1/v1' })
const config: ModelsConfig = readModelsConfig({
  providers: [provider('a'), provider('b')],
  chatModels: ['a1', 'b1', 'a2', 'a3'].map((model) => ({ providerId: model[0], model })),
  embeddingModels: [{ providerId: 'b', model: 'vectors', dimension: 3 }],
  defaults: { chat: { provider: 'a', model: 'a2' }, title: { provider: 'b', model: 'b1' } },
})

it('takes a provider out with its models and what they were chosen for', () => {
  const { providers, chatModels, embeddingModels, defaults } = providerRemoved('b')(config)
  expect(providers).toEqual([provider('a')])
  expect(chatModels!.map(({ model }) => model)).toEqual(['a1', 'a2', 'a3'])
  expect(embeddingModels).toEqual([])
  expect(defaults).toEqual({ chat: { provider: 'a', model: 'a2' } })
})

it('keeps a model chosen when it is given another ID', () => {
  const next = { providerId: 'a', model: 'a2-new' }
  const edited = { ...config, ...chatModelReplaced({ provider: 'a', model: 'a2' }, next)(config) }
  expect(edited.chatModels.map(({ model }) => model)).toEqual(['a1', 'b1', 'a2-new', 'a3'])
  expect(edited.defaults).toEqual({ chat: { provider: 'a', model: 'a2-new' }, title: { provider: 'b', model: 'b1' } })
  expect(isChosen(edited, next)).toBe(true)
  expect(isChosen(edited, edited.chatModels[0]!)).toBe(false)
})

it('moves a model among those of its provider and leaves the others in place', () => {
  expect(movedWithin(config.chatModels, 'a', 0, 2).map(({ model }) => model)).toEqual(['a2', 'b1', 'a3', 'a1'])
  expect(movedWithin(config.chatModels, 'a', 2, 0).map(({ model }) => model)).toEqual(['a3', 'b1', 'a1', 'a2'])
})
