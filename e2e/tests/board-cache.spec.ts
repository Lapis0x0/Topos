import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { expect, stagePane, test, type ToposApp } from '../fixtures.ts'

/** What boards keep on the device: counted, limited and cleared in the settings, whoever writes it. */

const CACHE = '.topos/cache/whiteboard'

/** A PNG with noise in it, which no encoder makes small. */
function png(seed: number, size = 240): Uint8Array {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    let crc = ~0
    for (const byte of body) {
      crc ^= byte
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length)
    body.copy(out, 4)
    out.writeUInt32BE(~crc >>> 0, body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(size, 0)
  head.writeUInt32BE(size, 4)
  head.set([8, 2], 8)
  let state = seed + 1
  const rows = Buffer.alloc((size * 3 + 1) * size)
  for (let i = 0; i < rows.length; i++) {
    state = (state * 48271) % 2147483647
    rows[i] = i % (size * 3 + 1) === 0 ? 0 : state & 255
  }
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return Buffer.concat([signature, chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

/** A board of `count` image cards of its own. */
async function imageBoard(app: ToposApp, name: string, count: number) {
  const nodes = Array.from({ length: count }, (_, i) => ({
    id: `${name}${i}`,
    type: 'file',
    x: 20 + (i % 4) * 150,
    y: 60 + Math.floor(i / 4) * 150,
    w: 140,
    h: 140,
    file: `${name}${i}.png`,
  }))
  for (let i = 0; i < count; i++) await app.write(`${name}${i}.png`, png(name.charCodeAt(0) * 100 + i))
  await app.write(`${name}.yoloboard`, JSON.stringify({ version: 1, camera: { x: 0, y: 0, scale: 1 }, nodes, edges: [] }))
}

const openBoard = async (page: Page, name: string) => {
  await page.locator(`.topos-files .topos-row[data-path="${name}.yoloboard"]`).waitFor()
  await page.evaluate((path) => void window.topos!.root.workspace.open(path), `${name}.yoloboard`)
  await expect(stagePane(page, `${name}.yoloboard`).locator('.topos-whiteboard-viewport')).toBeVisible()
}
/** The image files whose pictures are kept, by the index on the disk. */
const kept = async (app: ToposApp) => {
  const index = await app.read(`${CACHE}/image-thumbnails/index.json`).catch(() => '{"groups":{}}')
  return Object.keys((JSON.parse(index) as { groups: object }).groups).sort()
}
const names = (name: string, count: number) => Array.from({ length: count }, (_, i) => `${name}${i}.png`)
const part = (page: Page, name: string) => page.locator(`.topos-whiteboard-cache-parts [data-part="${name}"] dd`)
const total = (page: Page) => page.locator('.topos-whiteboard-cache-total')

test('a picture kept on the disk is the same picture after a restart', async ({ app }) => {
  const image = png(7)
  const asked = ['image', 'kept.png', 1, 'whole'] as const
  await app.page.evaluate(
    ([data, asked]) =>
      window
        .topos!.root.remote.service('whiteboard')
        .cachePicture(...asked, new Uint8Array(data), { width: 240, height: 240, stamp: '', meta: null }),
    [[...image], asked] as const,
  )
  await expect.poll(() => kept(app), { timeout: 15_000 }).toEqual(['kept.png'])
  await app.restart()
  const back = await app.page.evaluate(async (asked) => {
    const data = await window.topos!.root.remote.service('whiteboard').cachedPicture(...asked)
    if (!data) return null
    const { width, height } = await createImageBitmap(new Blob([data.slice()]))
    return { data: [...data], width, height }
  }, asked)
  expect(back).toMatchObject({ width: 240, height: 240 })
  expect(Buffer.from(back!.data).equals(Buffer.from(image))).toBe(true)
})

test('two windows keep their pictures side by side, and the settings count, limit and clear them', async ({ app, browserName }) => {
  test.skip(browserName === 'webkit', 'pictures wait for `requestIdleCallback`, which WebKit has not')
  const { page } = app
  const found: string[] = []
  await imageBoard(app, 'A', 8)
  await imageBoard(app, 'B', 8)
  const other = await page.context().newPage()
  for (const each of [page, other]) {
    each.on('pageerror', (error) => found.push(error.message))
    each.on('console', (message) => message.type() === 'error' && found.push(message.text()))
  }
  await other.goto(page.url())
  // both at once
  await Promise.all([openBoard(page, 'A'), openBoard(other, 'B')])
  await expect.poll(() => kept(app), { timeout: 15_000 }).toEqual([...names('A', 8), ...names('B', 8)])

  // what is on the disk is a picture, and is shown from there by a page that comes later
  const index = JSON.parse(await app.read(`${CACHE}/image-thumbnails/index.json`)) as { groups: Record<string, { dir: string }> }
  const folder = `${CACHE}/image-thumbnails/${index.groups['A0.png']!.dir}`
  const [file] = (await readdir(join(app.vault, folder))).filter((name) => name !== 'entries.json')
  expect(
    Buffer.from(await app.readBytes(`${folder}/${file}`))
      .subarray(1, 12)
      .toString('latin1'),
  ).toMatch(/PNG|IFF.*WEBP/s)
  await page.reload()
  // the two windows share a layout, and this one has the other's now
  await openBoard(page, 'A')
  await page.waitForTimeout(1000)
  expect(found).toEqual([])

  const settings = await app.settings('whiteboard')
  await expect(part(settings, 'images')).toHaveText(/^[\d.]+ (KB|MB)$/)
  await expect(part(settings, 'pdf')).toHaveText('0 B')
  const limit = settings.getByRole('combobox')
  await expect(limit.locator('option:checked')).toHaveText('1 GB')
  await limit.selectOption({ label: '200 MB' })
  await expect.poll(() => app.read(`${CACHE}/limit.json`).catch(() => '')).toContain(String(200 * 1024 * 1024))
  // far below any choice, all but what was used last goes
  const before = (await kept(app)).length
  await page.evaluate(() => window.topos!.root.remote.service('whiteboard').setCacheLimit(300_000))
  await expect.poll(async () => (await kept(app)).length).toBeLessThan(before)
  await expect(total(settings)).toHaveText(/^[12]\d\d KB$/)

  await limit.selectOption({ label: 'No limit' })
  await app.write(`${CACHE}/board-cameras.json`, '{"kept":{"x":1,"y":2,"scale":1,"at":1}}')
  await settings.getByRole('button', { name: 'Clear', exact: true }).last().click()
  await expect(total(settings)).toHaveText('0 B')
  await expect.poll(() => kept(app)).toEqual([])
  expect(await app.read(`${CACHE}/board-cameras.json`)).toContain('kept')
  // the open boards show what they showed
  for (const [each, name] of [
    [page, 'A'],
    [other, 'B'],
  ] as const) {
    await expect(stagePane(each, `${name}.yoloboard`).locator('.topos-whiteboard-viewport')).toBeVisible()
  }
  await app.closeSettings()

  // and a board opened again makes what it needs anew
  await app.restart()
  await openBoard(app.page, 'A')
  await expect.poll(() => kept(app), { timeout: 15_000 }).toEqual(expect.arrayContaining(names('A', 8)))
  const again = await app.settings('whiteboard')
  await expect(again.getByRole('combobox').locator('option:checked')).toHaveText('No limit')
  expect(found).toEqual([])
})

test('the search of the settings leads to the cache, and a whiteboard switched off takes its page along', async ({ app }) => {
  const settings = await app.settings('whiteboard')
  const search = settings.locator('.topos-settings-side input')
  const result = settings.locator('.topos-settings-result[data-section="whiteboard"]')
  await search.fill('cache')
  await expect(result.filter({ hasText: 'Clear the cache' })).toBeVisible()
  await search.fill('space limit')
  await result.first().click()
  await expect(settings.locator('.topos-setting[data-setting="Space limit"]')).toBeVisible()
  await app.page.evaluate(() => void window.topos!.disable('whiteboard'))
  await expect(result).toHaveCount(0)
  await search.fill('')
  await expect(settings.locator('.topos-settings-nav [data-section="whiteboard"]')).toHaveCount(0)
})
