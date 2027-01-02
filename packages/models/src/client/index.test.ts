import { expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { Actions, Addresses, I18n, Settings, Views, Workspace } from '@topos/core/client'
import { MemoryFileSystem } from '@topos/core/testing'
import { modelsClient, OPEN_MODEL_SETTINGS } from './index.ts'

it('offers to set up models only while there is a page for it', async () => {
  const root = new Context()
  await root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, {})
    ctx.use(I18n, { locale: 'en' })
    ctx.use(Views)
    ctx.use(Addresses)
    ctx.use(Settings)
    ctx.use(Workspace, { clientKind: 'test' })
    ctx.use(Actions)
    ctx.use(modelsClient)
  })
  await expect.poll(() => root.get('actions', false)?.get(OPEN_MODEL_SETTINGS)).toBeDefined()
  const action = root.actions.get(OPEN_MODEL_SETTINGS)!
  expect(action.available?.({ targets: [] })).toBe(false)
  root.settings.register({ id: 'ai/models', title: () => '', component: () => null })
  expect(action.available?.({ targets: [] })).toBe(true)
  await root.fiber.dispose()
})
