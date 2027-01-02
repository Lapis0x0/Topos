import { startFakeModelServer, type FakeModelServer } from '../packages/models/src/testing/index.ts'
import { test as base } from './fixtures.ts'

/** The app with a model on this machine behind it, which says "Hello there" or, asked as `fake-endless`, does not stop. */
export const test = base.extend<{ models: FakeModelServer & { use(model: string): Promise<void> } }>({
  models: async ({ app }, use) => {
    const server = await startFakeModelServer()
    const baseUrl = `${server.url}/v1`
    const choose = (model: string) =>
      app.page.evaluate(
        async ({ baseUrl, key, model }) => {
          const { config, remote } = window.topos!.root
          await remote.service('models').setSecrets('fake', { baseUrl, key, headers: [] })
          await config.update('models', {
            providers: [{ id: 'fake', name: 'Fake', preset: 'openai-compatible', api: 'openai-compatible', baseUrl }],
            chatModels: [{ providerId: 'fake', model }],
          })
        },
        { baseUrl, key: server.key, model },
      )
    await choose('fake-answer')
    await use({ ...server, requests: server.requests, use: choose })
    await server.stop()
  },
})
