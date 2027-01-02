import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { expect, stagePane, test, type ToposApp } from '../fixtures.ts'

interface Card {
  id: string
  type: string
  x: number
  y: number
  w: number
  h: number
  text?: string
  file?: string
  members?: string[]
  color?: string
  label?: string
}

const text = (id: string, x: number, y: number, content: string): Card => ({ id, type: 'text', x, y, w: 200, h: 100, text: content })

/** A board file, looked at from its origin at full size. */
const board = (nodes: Card[], camera = { x: 0, y: 0, scale: 1 }) => JSON.stringify({ version: 1, camera, nodes, edges: [] })

async function openBoard(app: ToposApp, nodes: Card[], camera?: { x: number; y: number; scale: number }) {
  await app.write('Board.yoloboard', board(nodes, camera))
  await app.page.locator('.topos-files .topos-row[data-path="Board.yoloboard"]').waitFor()
  await app.open('Board.yoloboard')
  const viewport = stagePane(app.page).locator('.topos-whiteboard-viewport')
  await viewport.waitFor()
  return viewport
}

const saved = async (app: ToposApp) =>
  JSON.parse(await app.read('Board.yoloboard')) as { nodes: Card[]; edges: { fromNode: string; toNode: string }[] }
const savedCard = async (app: ToposApp, id: string) => (await saved(app)).nodes.find((node) => node.id === id)

const cardEditor = (page: Page) => stagePane(page).locator('.topos-whiteboard-editor .cm-content')

const fileRow = (page: Page, path: string) => page.locator(`.topos-files .topos-row:not([data-exiting])[data-path="${path}"]`)
const menuItem = (page: Page, name: RegExp) => page.locator('.topos-menu:not([data-exiting]) .topos-menu-item', { hasText: name })

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 10, from.y + 10)
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await page.mouse.up()
}

test('makes a board, writes a card in it, and finds it there after a restart @smoke', async ({ app }) => {
  const { page } = app
  // the desktop app speaks the system's language
  await fileRow(page, 'notes').click({ button: 'right' })
  await menuItem(page, /New whiteboard|新建白板/).click()
  await expect(stagePane(page)).toHaveAttribute('data-address', /\.yoloboard$/)
  const path = (await stagePane(page).getAttribute('data-address'))!
  await stagePane(page)
    .locator('.topos-whiteboard-viewport')
    .dblclick({ position: { x: 300, y: 200 } })
  await page.keyboard.type('# An idea')
  await page.keyboard.press('Escape')
  await expect.poll(() => app.read(path)).toContain('# An idea')
  await app.restart()
  const { x, y, w } = (JSON.parse(await app.read(path)) as { nodes: Card[] }).nodes[0]!
  // most cards are drawn, not built: opening it to edit shows what it holds
  await stagePane(app.page, path)
    .locator('.topos-whiteboard-viewport')
    .dblclick({ position: { x: x + w / 2, y: y + 10 } })
  await expect(cardEditor(app.page)).toContainText('An idea')
})

test('drags a card, takes it back and does it again', async ({ app }) => {
  const { page } = app
  const viewport = await openBoard(app, [text('a', 100, 100, 'One')])
  const box = (await viewport.boundingBox())!
  await drag(page, { x: box.x + 200, y: box.y + 150 }, { x: box.x + 320, y: box.y + 290 })
  await expect.poll(async () => (await savedCard(app, 'a'))?.x).toBeGreaterThan(200)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => (await savedCard(app, 'a'))?.x).toBe(100)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect.poll(async () => (await savedCard(app, 'a'))?.x).toBeGreaterThan(200)
})

test('connects two cards, and groups what is selected', async ({ app }) => {
  const { page } = app
  const viewport = await openBoard(app, [text('a', 60, 100, 'One'), text('b', 420, 100, 'Two')])
  const box = (await viewport.boundingBox())!
  await page.mouse.move(box.x + 250, box.y + 150)
  // from the point on the first card's right side to the middle of the second
  await drag(page, { x: box.x + 260, y: box.y + 150 }, { x: box.x + 520, y: box.y + 150 })
  await expect.poll(async () => (await saved(app)).edges).toMatchObject([{ fromNode: 'a', toNode: 'b' }])

  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+a')
  await page.mouse.click(box.x + 160, box.y + 150, { button: 'right' })
  await page.locator('.topos-menu:not([data-exiting]) .topos-menu-item', { hasText: 'Group selection' }).click()
  await expect.poll(async () => (await saved(app)).nodes.find((node) => node.type === 'group')?.members?.toSorted()).toEqual(['a', 'b'])
})

test('deletes the selected card with a key, but not while one is being typed in', async ({ app }) => {
  const { page } = app
  const viewport = await openBoard(app, [text('a', 100, 100, 'One'), text('b', 400, 100, 'Two')])
  await viewport.click({ position: { x: 200, y: 150 } })
  await page.keyboard.press('Enter')
  await cardEditor(page).waitFor()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('Uno')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await savedCard(app, 'a'))?.text).toBe('Uno')
  await page.keyboard.press('Backspace')
  await expect.poll(async () => (await saved(app)).nodes.map((node) => node.id)).toEqual(['b'])
})

test('shows what another program wrote into the board, and keeps fields it does not know', async ({ app }) => {
  const { page } = app
  const viewport = await openBoard(app, [text('a', 100, 100, 'One')])
  const other = { ...JSON.parse(board([text('a', 100, 100, 'Changed elsewhere')])), madeBy: 'another app' }
  await app.write('Board.yoloboard', JSON.stringify(other))
  // the change comes in a moment later, and closes an editor opened on what was there before
  await expect(async () => {
    await viewport.dblclick({ position: { x: 200, y: 150 } })
    await expect(cardEditor(page)).toContainText('Changed elsewhere', { timeout: 1000 })
  }).toPass()
  await page.keyboard.press('Escape')
  const box = (await viewport.boundingBox())!
  await drag(page, { x: box.x + 200, y: box.y + 150 }, { x: box.x + 320, y: box.y + 290 })
  await expect.poll(async () => (await savedCard(app, 'a'))?.x).toBeGreaterThan(200)
  expect(await saved(app)).toMatchObject({ madeBy: 'another app' })
})

test('goes on typing in a card while another program adds one', async ({ app }) => {
  const { page } = app
  const viewport = await openBoard(app, [text('a', 100, 100, 'One')])
  await viewport.dblclick({ position: { x: 200, y: 150 } })
  await expect(cardEditor(page)).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Mine')
  await app.write('Board.yoloboard', board([text('a', 100, 100, 'One'), text('b', 400, 100, 'Theirs')]))
  await expect(viewport.locator('.topos-whiteboard-card', { hasText: 'Theirs' })).toBeVisible()
  await page.keyboard.type(' and more')
  await expect(cardEditor(page)).toHaveText('Mine and more')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await saved(app)).nodes.map((node) => node.text)).toEqual(['Mine and more', 'Theirs'])
})

test('zooms with the wheel and fits the board', async ({ app }) => {
  const { page } = app
  const viewport = await openBoard(app, [text('a', 100, 100, 'One'), text('b', 2000, 1200, 'Far')])
  const readout = stagePane(page).locator('.topos-whiteboard-control-readout')
  await expect(readout).toHaveText('100%')
  await viewport.hover()
  await page.keyboard.down('ControlOrMeta')
  await page.mouse.wheel(0, 200)
  await page.keyboard.up('ControlOrMeta')
  await expect(readout).not.toHaveText('100%')
  await viewport.click({ position: { x: 20, y: 400 } })
  await page.keyboard.press('Shift+1')
  // both cards in 1.4 thousand units of height: well under full size
  await expect.poll(async () => parseInt((await readout.textContent())!)).toBeLessThan(60)
})

const note = (id: string, x: number, file: string): Card => ({ id, type: 'file', x, y: 100, w: 260, h: 200, file })

test('edits a note in its card, and in the note itself', async ({ app }) => {
  const { page } = app
  const viewport = await openBoard(app, [note('a', 100, 'Target.md')])
  await viewport.dblclick({ position: { x: 200, y: 250 } })
  await expect(cardEditor(page)).toContainText('Target body.')
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('From the board.')
  await expect.poll(() => app.read('Target.md')).toBe('# Target\n\nTarget body.\nFrom the board.')
  await page.keyboard.press('Escape')
  await app.write('Target.md', '# Target\n\nChanged elsewhere.\n')
  await viewport.dblclick({ position: { x: 200, y: 250 } })
  await expect(cardEditor(page)).toContainText('Changed elsewhere.')
})

test('a card follows its note to a new name, also in a board that is not open', async ({ app }) => {
  const { page } = app
  await app.write('Closed.yoloboard', board([note('c', 0, 'Target.md'), text('t', 400, 100, 'See [[Target]]')]))
  await openBoard(app, [note('a', 100, 'Target.md')])
  await app.open('Target.md', { newTab: true })
  await stagePane(page).locator('.topos-note-title textarea').fill('Goal')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await savedCard(app, 'a'))?.file).toBe('Goal.md')
  await expect
    .poll(async () => (JSON.parse(await app.read('Closed.yoloboard')) as { nodes: Card[] }).nodes.map((node) => node.file ?? node.text))
    .toEqual(['Goal.md', 'See [[Goal]]'])
})

test('says that a note is gone, and shows it once it is back', async ({ app }) => {
  const viewport = await openBoard(app, [note('a', 100, 'Later.md')])
  await expect(viewport.locator('[data-node-id="a"]')).toContainText('Later.md')
  await app.write('Later.md', '# Later\n\nHere now.\n')
  await expect(viewport.locator('[data-node-id="a"]')).not.toContainText('Later.md')
  await viewport.dblclick({ position: { x: 200, y: 250 } })
  await expect(cardEditor(app.page)).toContainText('Here now.')
})

test('shows a picture and a page of the vault in their cards', async ({ app }) => {
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  await app.write('dot.png', Buffer.from(pixel, 'base64'))
  await app.write(
    'page.html',
    '<!doctype html><title>x</title><button onclick="this.textContent=localStorage.n=\'pressed\'">press</button>',
  )
  const viewport = await openBoard(app, [note('pic', 40, 'dot.png'), note('page', 340, 'page.html')])
  await expect.poll(() => viewport.locator('[data-node-id="pic"] img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1)
  // a page is a page: what it does and stores stays in its card, away from the app
  const frame = viewport.locator('[data-node-id="page"] iframe')
  await expect(frame).toHaveAttribute('sandbox', /^(?!.*allow-same-origin).*allow-scripts/)
  await expect(frame.contentFrame().locator('button')).toHaveText('press')
})

test('goes from a backlink to the card that makes it', async ({ app }) => {
  const { page } = app
  await app.write('Board.yoloboard', board([text('near', 100, 100, 'Here'), text('far', 6000, 5000, 'See [[Target]]')]))
  await app.open('Target.md')
  const backlink = page.locator('.topos-backlinks .topos-result[data-path="Board.yoloboard"]')
  await backlink.locator('mark').click()
  await stagePane(page, 'Board.yoloboard').locator('.topos-whiteboard-viewport').waitFor()
  // the card is in view and selected: a key acts on it
  await expect(stagePane(page).locator('.topos-whiteboard-selection-toolbar, [data-node-id="far"]').first()).toBeVisible()
  await page.keyboard.press('Backspace')
  await expect.poll(async () => (await saved(app)).nodes.map((node) => node.id)).toEqual(['near'])
})

/** A PDF with a page for each of `pages`, in one of the fonts a PDF may leave out. */
function pdf(...pages: string[]): string {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...pages.flatMap((words, i) => {
      const content = `BT /F1 24 Tf 40 300 Td (${words}) Tj ET`
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      ]
    }),
  ]
  let file = '%PDF-1.4\n'
  const offsets = objects.map((object, i) => {
    const at = file.length
    file += `${i + 1} 0 obj\n${object}\nendobj\n`
    return at
  })
  const xref = file.length
  const entries = offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries}`
  return `${file}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
}

test('reads a PDF in its card, marks a passage, and writes the marks into a copy', async ({ app }) => {
  const { page } = app
  await app.write('Paper.pdf', pdf('Remarkable findings'))
  const viewport = await openBoard(app, [{ id: 'p', type: 'file', x: 60, y: 100, w: 400, h: 400, file: 'Paper.pdf' }])
  const words = viewport.locator('.topos-pdf-text-layer span[data-idx]')
  // the first click picks the card, the second goes into it
  await viewport.click({ position: { x: 260, y: 400 } })
  await viewport.click({ position: { x: 260, y: 400 } })
  await expect(words).toHaveText('Remarkable findings')
  const { x, y, width, height } = (await words.boundingBox())!
  await drag(page, { x: x + 2, y: y + height / 2 }, { x: x + width - 2, y: y + height / 2 })
  await page.getByRole('button', { name: 'Highlight', exact: true }).click()
  const marks = async (path: string) =>
    (JSON.parse(await app.read(path).catch(() => '{"annotations":[]}')) as { annotations: { anchor: { quote: { exact: string } } }[] })
      .annotations
  await expect
    .poll(async () => (await marks('Paper.pdf.annotations.json')).map((mark) => mark.anchor.quote.exact))
    .toEqual(['Remarkable findings'])

  await fileRow(page, 'Paper.pdf').click({ button: 'right' })
  await menuItem(page, /Export PDF with annotations/).click()
  await expect(page.locator('.topos-files .topos-row[data-path^="Paper"][data-path$=".pdf"]')).toHaveCount(2)
})

test('imports an Obsidian canvas as a board beside it', async ({ app }) => {
  const { page } = app
  await app.write(
    'Plan.canvas',
    JSON.stringify({ nodes: [{ id: 'n', type: 'text', x: 0, y: 0, width: 200, height: 100, text: 'From the canvas' }], edges: [] }),
  )
  await fileRow(page, 'Plan.canvas').click({ button: 'right' })
  await menuItem(page, /Import as whiteboard/).click()
  await stagePane(page, 'Plan.yoloboard').locator('.topos-whiteboard-viewport').waitFor()
  expect(await app.read('Plan.yoloboard')).toContain('From the canvas')
})

/** Exports the open board as a PNG of one pixel a unit, and reads it back. */
async function exportPng(app: ToposApp) {
  const { page } = app
  // without a dialog to ask in, the browser downloads it
  await page.evaluate(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }))
  await fileRow(page, 'Board.yoloboard').click({ button: 'right' })
  await menuItem(page, /Export whiteboard/).click()
  const download = page.waitForEvent('download')
  await menuItem(page, /PNG/).first().click()
  const file = await download
  const png = (await readFile(await file.path())).toString('base64')
  /** The pixels of a part of the board; what is exported starts 40 units before its first card. */
  const pixels = (x: number, y: number, w = 1, h = 1) =>
    page.evaluate(
      async ({ png, x, y, w, h }) => {
        const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
        const ctx = new OffscreenCanvas(w, h).getContext('2d')!
        ctx.drawImage(picture, -x - 40, -y - 40)
        const { data } = ctx.getImageData(0, 0, w, h)
        return Array.from({ length: w * h }, (_, i) => Array.from(data.slice(i * 4, i * 4 + 3)) as [number, number, number])
      },
      { png, x, y, w, h },
    )
  return { name: file.suggestedFilename(), pixels }
}

test('exports every card, text and group of the board, wherever the board is looked at from', async ({ app }) => {
  const nodes = [
    text('first', 0, 0, 'First'),
    { ...text('sticky', 400, 400, 'Sticky'), color: '1' },
    { ...text('far', 2400, 1800, 'Far away'), h: 120 },
    { id: 'group', type: 'group', x: 380, y: 380, w: 240, h: 140, color: '4', label: 'Group', members: ['sticky'] },
  ]
  await openBoard(app, nodes, { x: 100, y: 100, scale: 0.2 })
  const { name, pixels } = await exportPng(app)
  expect(name).toBe('Board.png')

  const [[background], [wash], [sticky], [card], [border]] = await Promise.all([
    pixels(200, 250),
    pixels(390, 450),
    pixels(580, 480),
    pixels(2580, 1900),
    pixels(2500, 1800),
  ])
  expect(background).toEqual([255, 255, 255])
  // a green group, a red card in it, a white card with a line round it
  expect(wash![1]).toBeGreaterThan(wash![0])
  expect(sticky![0]).toBeGreaterThan(sticky![1])
  expect(card).toEqual([255, 255, 255])
  expect(border![0]).toBeLessThan(240)
  for (const [x, y] of [
    [0, 0],
    [400, 400],
    [2400, 1800],
  ] as const) {
    const ink = (await pixels(x + 15, y + 12, 100, 30)).filter(([r]) => r < 100)
    expect(ink.length, `the text of the card at ${x}, ${y}`).toBeGreaterThan(50)
  }
})

test('finds words in cards and notes, and goes to them', async ({ app }) => {
  const { page } = app
  const viewport = await openBoard(app, [text('a', 100, 100, 'Nothing here'), note('n', 5000, 'Target.md')])
  await viewport.click({ position: { x: 500, y: 500 } })
  await page.keyboard.press('ControlOrMeta+f')
  await page.keyboard.type('Target body')
  await expect(stagePane(page).locator('.topos-whiteboard-find')).toContainText('1 / 1')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  // the note is in the middle of the board now
  const { width, height } = (await viewport.boundingBox())!
  await viewport.dblclick({ position: { x: width / 2, y: height / 2 } })
  await expect(cardEditor(page)).toContainText('Target body.')
})

test('takes a passage dragged out of a PDF as a card that links back to it', async ({ app }) => {
  const { page } = app
  await app.write('Paper.pdf', pdf('Remarkable findings'))
  const viewport = await openBoard(app, [{ id: 'p', type: 'file', x: 40, y: 100, w: 300, h: 300, file: 'Paper.pdf' }])
  await viewport.click({ position: { x: 190, y: 350 } })
  await viewport.click({ position: { x: 190, y: 350 } })
  const words = viewport.locator('.topos-pdf-text-layer span[data-idx]')
  const { x, y, width, height } = (await words.boundingBox())!
  await drag(page, { x: x + 1, y: y + height / 2 }, { x: x + width - 1, y: y + height / 2 })
  await expect(page.getByRole('button', { name: 'Highlight', exact: true })).toBeVisible()
  // a selection is dragged only after a moment's press; a press that moves at once selects anew
  await page.mouse.move(x + width / 4, y + height / 2)
  await page.mouse.down()
  await page.waitForTimeout(300)
  const at = (await viewport.boundingBox())!
  await page.mouse.move(at.x + 450, at.y + 200, { steps: 6 })
  await page.mouse.move(at.x + 520, at.y + 250, { steps: 4 })
  await page.mouse.up()
  const excerpt = async () => (await saved(app)).nodes.find((node) => node.type === 'text')
  await expect.poll(async () => (await excerpt())?.text).toMatch(/Remarkable findings[^]*\[\[Paper\.pdf#page=1&selection=/)

  // its link goes back to the page it is from, read in the card that is in sight
  const card = viewport.locator(`[data-node-id="${(await excerpt())!.id}"]`)
  await page.keyboard.press('Escape')
  const made = (await excerpt())!
  await viewport.click({ position: { x: made.x + made.w / 2, y: made.y + made.h / 2 } })
  // the board takes the press and follows the link under it
  const link = (await card.locator('.topos-wikilink').boundingBox())!
  await page.mouse.click(link.x + link.width / 2, link.y + link.height / 2)
  await expect(viewport.locator('[data-node-id="p"]')).toHaveClass(/topos-whiteboard-card-entered/)
})

test('the marks on a PDF, and its card, follow it to a new name', async ({ app }) => {
  const { page } = app
  await app.write('Paper.pdf', pdf('Words'))
  await app.write('Paper.pdf.annotations.json', JSON.stringify({ version: 1, annotations: [] }))
  await openBoard(app, [{ id: 'p', type: 'file', x: 40, y: 100, w: 300, h: 300, file: 'Paper.pdf' }])
  await fileRow(page, 'Paper.pdf').click({ button: 'right' })
  await menuItem(page, /Rename/).click()
  const input = page.locator('.topos-dialog:not([data-exiting]) input')
  await input.fill('Study.pdf')
  await input.press('Enter')
  await expect.poll(async () => (await savedCard(app, 'p'))?.file).toBe('Study.pdf')
  await expect.poll(() => app.read('Study.pdf.annotations.json').catch(() => '')).toContain('annotations')
})

test('folds a group and opens it again with its cards where they were', async ({ app }) => {
  const { page } = app
  const cards = [text('a', 100, 150, 'One'), text('b', 100, 300, 'Two')]
  const group = { id: 'g', type: 'group', x: 80, y: 130, w: 240, h: 290, label: 'Pile', members: ['a', 'b'] }
  const viewport = await openBoard(app, [...cards, group])
  await viewport.getByText('Pile').click()
  await page.getByRole('button', { name: 'Collapse group' }).click()
  await expect.poll(async () => (await savedCard(app, 'g')) as unknown).toMatchObject({ collapsed: true, members: ['a', 'b'] })
  await page.getByRole('button', { name: 'Expand group' }).click()
  await expect.poll(async () => 'collapsed' in (await savedCard(app, 'g'))!).toBe(false)
  expect((await saved(app)).nodes.filter((node) => node.type === 'text')).toEqual(cards)
})

test('a page in a card keeps what it stored', async ({ app }) => {
  await app.write(
    'page.html',
    '<!doctype html><button onclick="localStorage.n = Number(localStorage.n ?? 0) + 1; show()"></button><script>const show = () => (document.querySelector("button").textContent = "pressed " + (localStorage.n ?? 0)); show()</script>',
  )
  const viewport = await openBoard(app, [note('page', 100, 'page.html')])
  const button = viewport.locator('[data-node-id="page"] iframe').contentFrame().locator('button')
  // the first click picks the card, the second is the page's
  await viewport.click({ position: { x: 230, y: 250 } })
  await viewport.click({ position: { x: 230, y: 250 } })
  await button.click()
  await expect(button).toHaveText('pressed 1')
  await expect.poll(async () => JSON.stringify(await savedCard(app, 'page'))).toContain('"storage"')
  await app.restart()
  await expect(stagePane(app.page).locator('[data-node-id="page"] iframe').contentFrame().locator('button')).toHaveText('pressed 1')
})

test.describe('files dragged from the tree', () => {
  const files = async (app: ToposApp) => (await saved(app)).nodes.flatMap((node) => node.file ?? []).sort()

  test('become cards where they are dropped: one, several, and all in a folder', async ({ app }) => {
    const { page } = app
    await app.write('notes/deep/Fourth.md', 'Four')
    const viewport = await openBoard(app, [text('a', 40, 40, 'One')])
    await fileRow(page, 'Target.md').dragTo(viewport, { targetPosition: { x: 500, y: 200 } })
    await expect.poll(() => files(app)).toEqual(['Target.md'])
    const { x, y, w, h } = (await saved(app)).nodes.at(-1)!
    expect([x + w / 2, y + h / 2].map(Math.round)).toEqual([500, 200])

    // the board has the keys now: undo takes the card back, not a file
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => files(app)).toEqual([])

    await fileRow(page, 'Target.md').click({ modifiers: ['ControlOrMeta'] })
    await fileRow(page, 'Welcome.md').click({ modifiers: ['ControlOrMeta'] })
    await fileRow(page, 'Welcome.md').dragTo(viewport, { targetPosition: { x: 400, y: 300 } })
    await expect.poll(() => files(app)).toEqual(['Target.md', 'Welcome.md'])
    const [one, two] = (await saved(app)).nodes.slice(-2) as [Card, Card]
    expect(one.x + one.w <= two.x || one.y + one.h <= two.y).toBe(true)
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => files(app)).toEqual([])

    await page
      .locator('.topos-files .topos-row[data-kind="folder"][data-path="notes"]')
      .dragTo(viewport, { targetPosition: { x: 400, y: 300 } })
    await expect.poll(() => files(app)).toEqual(['notes/Second.md', 'notes/deep/Fourth.md'])
  })

  test('go into the group they are dropped on, open or folded', async ({ app }) => {
    const { page } = app
    const group = (id: string, x: number, more: object) => ({ id, type: 'group', x, y: 130, w: 240, h: 290, label: id, ...more })
    const viewport = await openBoard(app, [
      text('a', 100, 150, 'One'),
      text('b', 500, 150, 'Two'),
      group('Pile', 80, { members: ['a'], bounds: [80, 130, 240, 290] }),
      group('Box', 480, { members: ['b'], collapsed: true }),
    ])
    const members = async (id: string) => (await savedCard(app, id))!.members!.length
    const row = (await fileRow(page, 'Target.md').boundingBox())!
    const at = (await viewport.boundingBox())!
    await page.mouse.move(row.x + 20, row.y + 10)
    await page.mouse.down()
    await page.mouse.move(at.x + 150, at.y + 300, { steps: 5 })
    await page.mouse.move(at.x + 200, at.y + 350, { steps: 3 })
    await expect(viewport.locator('.topos-whiteboard-group-drop-tag')).toContainText('Pile')
    await page.mouse.up()
    await expect.poll(() => members('Pile')).toBe(2)
    await expect(viewport.locator('.topos-whiteboard-group-drop-tag')).toHaveCount(0)

    await fileRow(page, 'Welcome.md').dragTo(viewport, { targetPosition: { x: 520, y: 170 } })
    await expect.poll(() => members('Box')).toBe(2)
    expect(await savedCard(app, 'Box')).toMatchObject({ collapsed: true })
  })

  test('go where a web card is asked for, and one that has no card says so', async ({ app }) => {
    const { page } = app
    await app.write('data.csv', 'a,b')
    const viewport = await openBoard(app, [text('a', 100, 100, 'One')])
    for (const path of ['data.csv', 'Board.yoloboard']) {
      await fileRow(page, path).dragTo(viewport, { targetPosition: { x: 500, y: 300 } })
      await expect(page.locator('.topos-notice').last()).toContainText('can be dropped onto a whiteboard')
    }
    expect((await saved(app)).nodes).toHaveLength(1)
    await page.getByRole('button', { name: 'Add web page' }).click()
    await fileRow(page, 'Target.md').dragTo(page.locator('.topos-whiteboard-prompt-drop'))
    await expect.poll(() => files(app)).toEqual(['Target.md'])
  })
})
