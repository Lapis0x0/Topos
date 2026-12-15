import type { Locator, Page } from '@playwright/test'
import { caretAfter, editor, expect, stagePane, test, VAULT } from '../fixtures.ts'

// Tests tagged @smoke also run against the Electron app; the rest cover the
// shared client and host once, in Chromium (and in WebKit and Firefox before a release).

test('opens a note from the file tree, saves edits, and leaves the rest of the file alone @smoke', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  await expect(editor(page)).toContainText('Last line.')
  await caretAfter(page, 'Last line.')
  await page.keyboard.type(' Edited.')
  await expect.poll(() => app.read('Welcome.md')).toBe(String(VAULT['Welcome.md']).replace('Last line.', 'Last line. Edited.'))
})

test('keeps a CRLF file byte for byte, and its line endings after an edit', async ({ app }) => {
  const { page } = app
  await app.open('CRLF.md')
  await caretAfter(page, 'Line two')
  await page.keyboard.type('!')
  await expect.poll(() => app.read('CRLF.md')).toBe('# Windows\r\n\r\nLine one\r\nLine two!\r\n')
})

test('shows a change made by another program in the open editor', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await expect(editor(page)).toContainText('Target body.')
  await app.write('Target.md', '# Target\n\nChanged elsewhere.\n')
  await expect(editor(page)).toContainText('Changed elsewhere.')
  await expect(editor(page)).not.toContainText('Target body.')
})

test('follows a wikilink to its note @smoke', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  await stagePane(page).locator('.topos-wikilink', { hasText: 'Target' }).click()
  await expect(stagePane(page, 'Target.md')).toBeVisible()
  await expect(editor(page)).toContainText('Target body.')
})

test('creates the note when a wikilink points nowhere', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  await caretAfter(page, 'Last line.')
  await page.keyboard.type(' [[Fresh idea]] ')
  await page.keyboard.press('Escape')
  await caretAfter(page, 'Welcome')
  await stagePane(page).locator('.topos-wikilink', { hasText: 'Fresh idea' }).click()
  await expect(stagePane(page, 'Fresh idea.md')).toBeVisible()
  await expect.poll(() => app.read('Fresh idea.md')).toBe('')
})

test('completes a wikilink after [[', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  await caretAfter(page, 'Last line.')
  await page.keyboard.type(' [[Sec')
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('Second')
  // CodeMirror ignores accept keys for a moment after the list opens
  await page.waitForTimeout(150)
  await page.keyboard.press('Enter')
  await expect.poll(() => app.read('Welcome.md')).toContain('Last line. [[Second]]')
})

test('switches the wikilink plugin off and on without reloading @smoke', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  const links = stagePane(page).locator('.topos-wikilink')
  await expect(links).toHaveCount(2)
  await page.evaluate(() => ((window as unknown as { reloadMarker: number }).reloadMarker = 1))
  await page.evaluate(() => window.topos!.disable('wikilinks'))
  await expect(links).toHaveCount(0)
  await expect(editor(page)).toContainText('[[Target]]')
  await page.evaluate(() => window.topos!.enable('wikilinks'))
  await expect(links).toHaveCount(2)
  expect(await page.evaluate(() => (window as unknown as { reloadMarker?: number }).reloadMarker)).toBe(1)
})

test('reopens the same tabs at the same caret after a restart @smoke', async ({ app }) => {
  await app.open('Target.md')
  await app.open('Welcome.md', { newTab: true })
  await caretAfter(app.page, 'See ')
  // let the workspace write its layout
  await expect.poll(() => app.read(`.topos/workspace/${app.kind}.json`).catch(() => ''), { timeout: 5000 }).toContain('"anchor"')
  await app.page.waitForTimeout(800)
  await app.restart()
  const { page } = app
  await expect(page.locator('.topos-tab')).toHaveText([/Target/, /Welcome/])
  await expect(stagePane(page, 'Welcome.md')).toBeVisible()
  await editor(page).focus()
  await page.keyboard.type('X')
  await expect.poll(() => app.read('Welcome.md')).toContain('the second note]].X')
})

test('shows a placeholder for a file type no plugin can open', async ({ app }) => {
  const { page } = app
  await app.open('data.xyz')
  const placeholder = stagePane(page).locator('.topos-placeholder')
  await expect(placeholder.locator('.topos-placeholder-title')).toHaveText('data.xyz')
  await expect(placeholder.locator('.topos-placeholder-message')).toHaveText('No plugin can open this kind of file.')
  expect(await app.read('data.xyz')).toBe(VAULT['data.xyz'])
})

test('asks for the token when it is missing or wrong', async ({ app }) => {
  test.skip(app.kind === 'desktop', 'the desktop app always passes its own token')
  const { page } = app
  await page.evaluate(() => localStorage.setItem('topos.token', 'wrong'))
  await page.goto(new URL('/', page.url()).toString())
  await expect(page.locator('.topos-signin input[name="token"]')).toBeVisible()
  await page.locator('.topos-signin input[name="token"]').fill('e2e-token')
  await page.locator('.topos-signin button').click()
  await expect(page.locator('.topos-tree')).toBeVisible()
})

test('renames a note from the file tree and updates the links to it @smoke', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  await page.locator('button.topos-tree-file[data-path="Target.md"]').click({ button: 'right' })
  await page.locator('.topos-menu-item', { hasText: /Rename|重命名/ }).click()
  const input = page.locator('.topos-dialog-input')
  await expect(input).toHaveValue('Target.md')
  await input.fill('Goal.md')
  await input.press('Enter')
  await expect(page.locator('button.topos-tree-file[data-path="Goal.md"]')).toBeVisible()
  await expect.poll(() => app.read('Welcome.md')).toContain('See [[Goal]] and')
  // the open editor shows the rewritten link
  await expect(stagePane(page).locator('.topos-wikilink', { hasText: 'Goal' })).toBeVisible()
})

test('finds files with the quick switcher and runs commands from the palette', async ({ app }) => {
  const { page } = app
  await page.locator('.topos-tree').click()
  await page.keyboard.press('ControlOrMeta+o')
  await page.locator('.topos-picker-input').fill('seco')
  await page.keyboard.press('Enter')
  await expect(stagePane(page, 'notes/Second.md')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+p')
  await page.locator('.topos-picker-input').fill('new note')
  await page.keyboard.press('Enter')
  await expect(stagePane(page)).toHaveAttribute('data-address', /^notes\/(Untitled|未命名)\.md$/)
})

test('deletes a file after confirmation', async ({ app }) => {
  const { page } = app
  await page.locator('button.topos-tree-file[data-path="data.xyz"]').click({ button: 'right' })
  await page.locator('.topos-menu-item', { hasText: /Delete|删除/ }).click()
  await page.locator('.topos-dialog button.topos-danger').click()
  await expect(page.locator('button.topos-tree-file[data-path="data.xyz"]')).toHaveCount(0)
  await expect
    .poll(() =>
      app.read('data.xyz').then(
        () => 'exists',
        () => 'gone',
      ),
    )
    .toBe('gone')
})

test('switches plugins and the language in the settings, saved with the vault', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  await page.locator('.topos-settings-button').click()
  await page.locator('.topos-settings select').selectOption('zh')
  await expect(page.locator('.topos-dock-tab[data-address="/"] button')).toHaveAttribute('aria-label', '文件')
  await page.locator('input[data-plugin="wikilinks"]').uncheck()
  await expect(stagePane(page).locator('.topos-wikilink')).toHaveCount(0)
  await expect.poll(() => app.read('.topos/config/plugins.json')).toContain('"wikilinks": false')
  await expect.poll(() => app.read('.topos/config/general.json')).toContain('"language": "zh"')
  await page.keyboard.press('Escape')
  await app.restart()
  await expect(app.page.locator('.topos-dock-tab[data-address="/"] button')).toHaveAttribute('aria-label', '文件')
  await app.open('Welcome.md')
  await expect(editor(app.page)).toContainText('[[Target]]')
})

test('searches all files and opens a result at its line', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await page.keyboard.press('ControlOrMeta+Shift+f')
  await page.locator('.topos-search-input').fill('last line')
  const result = page.locator('.topos-search .topos-search-result[data-path="Welcome.md"]')
  await expect(result.locator('mark')).toHaveText(['Last', 'line'])
  await result.locator('.topos-search-line').click()
  const view = stagePane(page, 'Welcome.md')
  await expect(view).toBeVisible()
  // the cursor is on the matched line: typing lands there
  await expect(editor(page)).toBeFocused()
  await page.keyboard.type('Inserted ')
  await expect.poll(() => app.read('Welcome.md')).toContain('Inserted Last line.')
  // results follow edits made elsewhere
  await app.write('New.md', 'another last line here')
  await expect(page.locator('.topos-search .topos-search-result[data-path="New.md"]')).toBeVisible()
})

test('lists the backlinks of the file in front', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  const backlink = page.locator('.topos-backlinks .topos-search-result[data-path="Welcome.md"]')
  await expect(backlink.locator('mark')).toHaveText('Target')
  await app.write('notes/Third.md', 'Also see [[Target]].')
  await expect(page.locator('.topos-backlinks .topos-search-result[data-path="notes/Third.md"]')).toBeVisible()
  await backlink.locator('.topos-search-file').click()
  await expect(stagePane(page, 'Welcome.md')).toBeVisible()
  await expect(page.locator('.topos-panel-empty')).toHaveText(/No other file links here|没有其他文件链接到这里/)
})

/** A 1×1 PNG. */
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) =>
  c.charCodeAt(0),
)

test('shows embedded notes, sections and images in place @smoke', async ({ app }) => {
  const { page } = app
  await app.write('dot.png', PNG)
  await app.write('Embeds.md', 'Intro\n\n![[Target]]\n\n![[Welcome#Welcome]]\n\n![[dot.png|40]]\n\n![[Nowhere]]\n')
  await app.open('Embeds.md')
  const view = stagePane(page)
  const cards = view.locator('.topos-embed-card')
  await expect(cards.first()).toContainText('Target body.')
  await expect(cards.first().locator('.topos-card-title')).toHaveText('Target')
  await expect(cards.nth(1)).toContainText('Last line.')
  await expect(cards.nth(1).locator('.topos-card-title')).toHaveText('Welcome')
  // the embedded note's own wikilinks are rendered as links
  await expect(cards.locator('.topos-wikilink', { hasText: 'Target' })).toBeVisible()
  await expect.poll(() => view.locator('.topos-embed-image img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1)
  await expect(view.locator('.topos-embed-missing')).toContainText('Nowhere')
  await cards.first().locator('.topos-card-title').click()
  await expect(stagePane(page, 'Target.md')).toBeVisible()
})

test('shows a note embedded in itself as a link, one level down', async ({ app }) => {
  const { page } = app
  await app.write('Ping.md', 'Ping body.\n\n![[Pong]]\n')
  await app.write('Pong.md', 'Pong body.\n\n![[Ping]]\n')
  await app.open('Ping.md')
  const view = stagePane(page)
  const card = view.locator('.topos-embed-card')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('Pong body.')
  const cycle = card.locator('.topos-embed-cycle')
  await expect(cycle).toHaveAttribute('data-address', 'Ping.md')
  await expect(cycle.locator('.topos-ref-title')).toHaveText('Ping')
})

test('follows a link to a heading to that line', async ({ app }) => {
  const { page } = app
  const filler = Array.from({ length: 80 }, (_, i) => `Line ${i}`).join('\n\n')
  await app.write('Long.md', `# Long\n\n${filler}\n\n## Deep\n\nbottom\n`)
  await app.write('Links.md', 'Go to [[Long#Deep]].\n')
  await app.open('Links.md')
  await stagePane(page).locator('.topos-wikilink').click()
  await expect(stagePane(page, 'Long.md')).toBeVisible()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.type('X')
  await expect.poll(() => app.read('Long.md')).toContain('X## Deep')
})

test('styles tags and highlights, and searches a tag on click', async ({ app }) => {
  const { page } = app
  await app.write('Tags.md', 'Has #project and ==marked== text\n')
  await app.write('Other.md', 'Also #project\n')
  await app.open('Tags.md')
  const view = stagePane(page)
  await expect(view.locator('.topos-highlight')).toHaveText('marked')
  await view.locator('.topos-tag', { hasText: 'project' }).click()
  await expect(page.locator('.topos-search-input')).toHaveValue('#project')
  await expect(page.locator('.topos-search .topos-search-result')).toHaveCount(2)
})

test('draws Obsidian callouts with their titles', async ({ app }) => {
  const { page } = app
  await app.write('Callouts.md', 'Top\n\n> [!info] Read this\n> body\n\n> [!bug]\n> broken\n')
  await app.open('Callouts.md')
  const view = stagePane(page)
  await expect(view.locator('.om-callout-h .om-callout-title')).toHaveText(['Read this', 'Bug'])
  await expect(view.locator('.om-callout-h-caution')).toHaveCount(1)
})

/** Drag a tab with the mouse onto a point inside `target`, which may only appear once the drag started. */
async function dragTab(page: Page, address: string, target: () => Locator, at: 'center' | 'right' = 'center') {
  await page.locator(`[draggable="true"][data-address="${address}"]`).hover()
  await page.mouse.down()
  await page.mouse.move(400, 400, { steps: 4 })
  const box = (await target().boundingBox())!
  const x = at === 'right' ? box.x + box.width - 12 : box.x + box.width / 2
  await page.mouse.move(x, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()
}

test('splits the stage by dragging a tab beside it, docks one to an edge, and restores both after a restart', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await app.open('Welcome.md', { newTab: true })
  await dragTab(page, 'Welcome.md', () => page.locator('.topos-stage .topos-stack-body').first(), 'right')
  await expect(page.locator('.topos-stage .topos-split[data-direction="row"] > .topos-split-child')).toHaveCount(2)
  await expect(stagePane(page, 'Target.md')).toBeVisible()
  await expect(stagePane(page, 'Welcome.md')).toBeVisible()

  await app.open('notes/Second.md', { newTab: true })
  await dragTab(page, 'notes/Second.md', () => page.locator('.topos-edge-target[data-edge="bottom"]'))
  const docked = page.locator('.topos-dock[data-edge="bottom"] .topos-pane[data-address="notes/Second.md"]')
  await expect(docked).toBeVisible()

  await expect.poll(() => app.read(`.topos/workspace/${app.kind}.json`).catch(() => ''), { timeout: 5000 }).toContain('notes/Second.md')
  await page.waitForTimeout(800)
  await app.restart()
  await expect(app.page.locator('.topos-stage .topos-split[data-direction="row"] > .topos-split-child')).toHaveCount(2)
  await expect(app.page.locator('.topos-dock[data-edge="bottom"] .topos-pane[data-address="notes/Second.md"]')).toBeVisible()
})

test('follows the current note in the backlinks, and keeps a pinned note', async ({ app }) => {
  const { page } = app
  const backlinks = page.locator('.topos-pane[data-area="right"][data-address^="topos:backlinks"]')
  await expect(backlinks).toContainText(/No note is open|没有打开的笔记/)
  await app.open('Target.md')
  await expect(backlinks.locator('.topos-search-result[data-path="Welcome.md"]')).toBeVisible()
  await expect(backlinks.locator('.topos-pane-breadcrumb')).toHaveText(/Current note\s*›\s*Backlinks/)

  await backlinks.locator('.topos-pane-header button[aria-pressed="false"]').click()
  await expect(backlinks).toHaveAttribute('data-address', 'topos:backlinks?of=Target.md')
  await expect(backlinks.locator('.topos-pane-breadcrumb')).toHaveText(/Target\s*›\s*Backlinks/)
  await app.open('Welcome.md')
  // pinned: still about Target
  await expect(backlinks.locator('.topos-search-result[data-path="Welcome.md"]')).toBeVisible()

  await backlinks.locator('.topos-pane-header button[aria-pressed="true"]').click()
  await expect(backlinks).toHaveAttribute('data-address', 'topos:backlinks')
  await expect(backlinks.locator('.topos-panel-empty')).toHaveText(/No other file links here/)
})

test('offers the same action in the page header, a context menu, the palette and at a drop point', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await expect(stagePane(page).locator('.topos-pane-header [data-action="file.move"]')).toBeVisible()

  await page.locator('button.topos-tree-file[data-path="Welcome.md"]').click({ button: 'right' })
  await expect(page.locator('.topos-menu-item', { hasText: 'Move to…' })).toBeVisible()
  await page.keyboard.press('Escape')

  // from the palette it acts on the current note
  await page.keyboard.press('ControlOrMeta+p')
  await page.locator('.topos-picker-input').fill('move to')
  await page.keyboard.press('Enter')
  await page.locator('.topos-picker-input').fill('notes')
  await page.keyboard.press('Enter')
  await expect.poll(() => app.read('notes/Target.md').catch(() => null)).toBe(VAULT['Target.md'])
  await expect(stagePane(page, 'notes/Target.md')).toBeVisible()

  // dragged onto a folder, the drop point names it
  const folder = page.locator('button.topos-tree-folder[data-path="notes"]')
  await page.locator('button.topos-tree-file[data-path="Welcome.md"]').hover()
  await page.mouse.down()
  await page.mouse.move(100, 400, { steps: 4 })
  const box = (await folder.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 })
  await expect(folder.locator('.topos-drop-label')).toHaveText('Move here')
  await page.mouse.up()
  await expect.poll(() => app.read('notes/Welcome.md').catch(() => null)).toContain('Last line.')
})
