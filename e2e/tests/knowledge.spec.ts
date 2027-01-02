import { fakeEmbeddings, type FakeEmbeddings } from '../../packages/knowledge/src/testing/fake-embeddings.ts'
import { editor, expect, test, type ToposApp } from '../fixtures.ts'

let embeddings: FakeEmbeddings

/** What of the app's root context (the development and test handle) these tests use. */
interface Handle {
  topos: {
    root: {
      config: { update(namespace: string, values: object): Promise<void> }
      workspace: { open(address: string): string }
      actions: { run(id: string): boolean }
    }
  }
}
test.beforeEach(async () => void (embeddings = await fakeEmbeddings()))
test.afterEach(() => embeddings.close())

/** Set up a provider with an embedding model, as the Models tab would, and open the knowledge base tab. */
async function openSettings({ page }: ToposApp) {
  await page.evaluate(async (url) => {
    const { root } = (window as unknown as Handle).topos
    await root.config.update('models', {
      providers: [{ id: 'fake', name: 'Fake', preset: 'custom', api: 'openai-compatible', baseUrl: url }],
      embeddingModels: [{ providerId: 'fake', model: 'bag', dimension: 64 }],
    })
    root.workspace.open('topos:settings/ai/knowledge')
  }, embeddings.url)
  return page.locator('.topos-knowledge-settings')
}

async function createBase({ page }: ToposApp, name: string) {
  await page.locator('.topos-tile-new').click()
  const dialog = page.locator('dialog.topos-dialog')
  await dialog.getByRole('textbox').first().fill(name)
  await dialog.locator('button[data-variant="primary"]').click()
  await expect(dialog).toHaveCount(0)
}

const similar = (app: ToposApp) => app.page.locator('.topos-knowledge-similar')

test('builds a knowledge base, updates what changed, keeps it over a restart and lists similar notes', async ({ app }) => {
  test.setTimeout(90_000)
  await app.write('notes/Apples.md', '# Apples\n\nApples and pears ripen in the orchard in autumn.\n')
  await app.write('notes/Orchard.md', '# Orchard\n\nThe orchard needs pruning before the apples ripen.\n')
  const settings = await openSettings(app)
  await createBase(app, 'Garden')

  await settings.locator('.topos-knowledge-model').first().getByRole('button').click()
  await settings.locator('.topos-knowledge-status button[data-variant="primary"]').click()
  const card = settings.locator('.topos-knowledge-base')
  await expect(card).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
  await expect(card.locator('.topos-knowledge-numbers strong').first()).toHaveText('6')
  const first = embeddings.inputs.length
  expect(first).toBe(6)

  await app.write('notes/Apples.md', '# Apples\n\nThe orchard apples ripen and then wait in the cellar.\n')
  await expect(card).toHaveAttribute('data-state', 'pending')
  await app.page.locator('.topos-knowledge-status-actions button', { hasText: /Update now|立即更新/ }).click()
  await expect(card).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
  expect(embeddings.inputs.slice(first)).toHaveLength(1)

  await app.restart()
  await app.open('notes/Orchard.md')
  await app.page.evaluate(() => (window as unknown as Handle).topos.root.actions.run('knowledge.similar'))
  const cards = similar(app).locator('.topos-knowledge-card')
  await expect(cards.first()).toHaveAttribute('data-path', 'notes/Apples.md', { timeout: 15_000 })
  expect(embeddings.inputs).toHaveLength(first + 1)
  // without the heading and its mark
  await expect(cards.first().locator('.topos-knowledge-card-preview')).toHaveText(/^The orchard apples ripen/)

  await cards
    .first()
    .getByRole('button', { name: /passages|命中/ })
    .click()
  await expect(cards.first().locator('.topos-knowledge-snippet')).toContainText('cellar')

  await editor(app.page).locator('.cm-line', { hasText: 'pruning' }).click()
  await app.page.keyboard.press('End')
  await cards
    .first()
    .getByRole('button', { name: /Insert link|插入链接/ })
    .click()
  await expect.poll(() => app.read('notes/Orchard.md')).toContain('[[Apples]]')

  // a local model that was never downloaded is said to be missing, not reported as a failed run
  await app.page.evaluate(async () => {
    const { root } = (window as unknown as Handle).topos
    await root.config.update('knowledge', { embedding: { provider: 'local', model: 'bge-small-zh-v1.5' } })
    root.workspace.open('topos:settings/ai/knowledge')
  })
  const status = app.page.locator('.topos-knowledge-status')
  await expect(status.locator('.topos-knowledge-status-line')).toContainText(/not downloaded|尚未下载/)
  await expect(status.getByRole('button', { name: /Download the model|下载模型/ })).toBeVisible()
  await expect(app.page.locator('.topos-knowledge-base')).not.toHaveAttribute('data-state', 'attention')
})
