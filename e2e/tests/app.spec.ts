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
  await expect.poll(() => app.read('Fresh idea.md').catch(() => null)).toBe('')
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
  await expect(page.locator('.topos-tab:not([data-exiting])')).toHaveText([/Target/, /Welcome/])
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
  await expect(page.locator('.topos-files')).toBeVisible()
})

test('renames a note from the file tree and updates the links to it @smoke', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  await page.locator('.topos-files .topos-row:not([data-exiting])[data-path="Target.md"]').click({ button: 'right' })
  await page.locator('.topos-menu:not([data-exiting]) .topos-menu-item', { hasText: /Rename|重命名/ }).click()
  const input = page.locator('.topos-dialog:not([data-exiting]) input')
  await expect(input).toHaveValue('Target.md')
  await input.fill('Goal.md')
  await input.press('Enter')
  await expect(page.locator('.topos-files .topos-row:not([data-exiting])[data-path="Goal.md"]')).toBeVisible()
  await expect.poll(() => app.read('Welcome.md')).toContain('See [[Goal]] and')
  // the open editor shows the rewritten link
  await expect(stagePane(page).locator('.topos-wikilink', { hasText: 'Goal' })).toBeVisible()
})

test('finds files with the quick switcher and runs commands from the palette', async ({ app }) => {
  const { page } = app
  await page.locator('.topos-files').click()
  await page.keyboard.press('ControlOrMeta+o')
  await page.locator('.topos-palette-input').fill('seco')
  await page.keyboard.press('Enter')
  await expect(stagePane(page, 'notes/Second.md')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+p')
  await page.locator('.topos-palette-input').fill('new note')
  await page.keyboard.press('Enter')
  await expect(stagePane(page)).toHaveAttribute('data-address', /^notes\/(Untitled|未命名)\.md$/)
})

test('deletes a file into the trash of the vault', async ({ app }) => {
  const { page } = app
  await page.locator('.topos-files .topos-row:not([data-exiting])[data-path="data.xyz"]').click({ button: 'right' })
  await page.locator('.topos-menu:not([data-exiting]) .topos-menu-item', { hasText: /Delete|删除/ }).click()
  await expect(page.locator('.topos-files .topos-row:not([data-exiting])[data-path="data.xyz"]')).toHaveCount(0)
  await expect
    .poll(() =>
      app.read('data.xyz').then(
        () => 'exists',
        () => 'gone',
      ),
    )
    .toBe('gone')
  await app.read('.trash/data.xyz')
})

test('switches plugins and the language in the settings, saved with the vault', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  await app.settings()
  await page.getByRole('radio', { name: '中文' }).click()
  await expect(page.locator('.topos-dock-tab[data-address="/"] button')).toHaveAttribute('aria-label', '文件')
  await page.locator('.topos-settings-nav [data-section="plugins"]').click()
  await page.locator('button[data-plugin="wikilinks"]').click()
  await expect(page.locator('.topos-pane[data-address="Welcome.md"] .topos-wikilink')).toHaveCount(0)
  await expect.poll(() => app.read('.topos/config/plugins.json').catch(() => '')).toContain('"wikilinks": false')
  await expect.poll(() => app.read('.topos/config/general.json').catch(() => '')).toContain('"language": "zh"')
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
  await page.locator('.topos-search-field input').fill('last line')
  const result = page.locator('.topos-search .topos-result[data-path="Welcome.md"]')
  await expect(result.locator('mark')).toHaveText(['Last', 'line'])
  // the query is part of the search's address
  await expect(page.locator('.topos-pane[data-address^="topos:search?q=last"]')).toBeVisible()
  await result.locator('.topos-snippet').click()
  const view = stagePane(page, 'Welcome.md')
  await expect(view).toBeVisible()
  // the cursor is on the matched line: typing lands there
  await expect(editor(page)).toBeFocused()
  await page.keyboard.type('Inserted ')
  await expect.poll(() => app.read('Welcome.md')).toContain('Inserted Last line.')
  // results follow edits made elsewhere
  await app.write('New.md', 'another last line here')
  await expect(page.locator('.topos-search .topos-result[data-path="New.md"]')).toBeVisible()
})

test('lists the backlinks of the file in front', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  const backlink = page.locator('.topos-backlinks .topos-result[data-path="Welcome.md"]')
  await expect(backlink.locator('mark')).toHaveText('Target')
  await app.write('notes/Third.md', 'Also see [[Target]].')
  await expect(page.locator('.topos-backlinks .topos-result[data-path="notes/Third.md"]')).toBeVisible()
  await backlink.locator('.topos-row').click()
  await expect(stagePane(page, 'Welcome.md')).toBeVisible()
  await expect(page.locator('.topos-pane[data-area="right"][data-address="topos:note"] .topos-note-info-none')).toHaveText(
    /No other note links here/,
  )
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
  await expect(page.locator('.topos-search-field input')).toHaveValue('#project')
  await expect(page.locator('.topos-search .topos-result')).toHaveCount(2)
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
  await page.locator(`.topos-tabbar [data-tab-index][data-address="${address}"]`).hover()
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
  const backlinks = page.locator('.topos-pane[data-area="right"][data-address^="topos:note"]')
  await expect(backlinks).toContainText(/No note is open|没有打开的笔记/)
  await app.open('Target.md')
  await expect(backlinks.locator('.topos-result[data-path="Welcome.md"]')).toBeVisible()
  // following, the dock's tab says all there is to say
  await expect(backlinks.locator('.topos-pane-header')).toHaveCount(0)

  await page.locator('.topos-tabbar[data-area="right"] button[aria-pressed="false"]').click()
  await expect(backlinks).toHaveAttribute('data-address', 'topos:note?of=Target.md')
  await expect(backlinks.locator('.topos-pane-breadcrumb')).toHaveText(/Target\s*›\s*Current note/)
  await app.open('Welcome.md')
  // pinned: still about Target
  await expect(backlinks.locator('.topos-result[data-path="Welcome.md"]')).toBeVisible()

  await backlinks.locator('.topos-pane-header button[aria-pressed="true"]').click()
  await expect(backlinks).toHaveAttribute('data-address', 'topos:note')
  await expect(backlinks.locator('.topos-note-info-none')).toHaveText(/No other note links here/)
})

test('offers the same action in the page’s menu, a context menu, the palette and at a drop point', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await stagePane(page).locator('.topos-pane-header').getByRole('button', { name: 'More', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Move to…' })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.locator('.topos-files .topos-row:not([data-exiting])[data-path="Welcome.md"]').click({ button: 'right' })
  await expect(page.locator('.topos-menu:not([data-exiting]) .topos-menu-item', { hasText: 'Move to…' })).toBeVisible()
  await page.keyboard.press('Escape')

  // the closed menu gave the focus back to the row; in the note, the palette acts on the note
  await expect(page.locator('.topos-files .topos-row[data-path="Welcome.md"]')).toBeFocused()
  await editor(page).click()
  await page.keyboard.press('ControlOrMeta+p')
  await page.locator('.topos-palette-input').fill('move to')
  await page.keyboard.press('Enter')
  await page.locator('.topos-palette-input').fill('notes')
  await page.keyboard.press('Enter')
  await expect.poll(() => app.read('notes/Target.md').catch(() => null)).toBe(VAULT['Target.md'])
  await expect(stagePane(page, 'notes/Target.md')).toBeVisible()

  // dragged onto a folder, the drop point names it
  const folder = page.locator('.topos-files .topos-row[data-kind="folder"][data-path="notes"]')
  await page.locator('.topos-files .topos-row:not([data-exiting])[data-path="Welcome.md"]').hover()
  await page.mouse.down()
  await page.mouse.move(100, 400, { steps: 4 })
  const box = (await folder.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 })
  await expect(folder.getByText('Move here')).toBeVisible()
  await page.mouse.up()
  await expect.poll(() => app.read('notes/Welcome.md').catch(() => null)).toContain('Last line.')
})

test('selects several files in the tree and deletes them together', async ({ app }) => {
  const { page } = app
  const row = (path: string) => page.locator(`.topos-files .topos-row:not([data-exiting])[data-path="${path}"]`)
  await row('CRLF.md').click()
  await row('data.xyz').click({ modifiers: ['ControlOrMeta'] })
  await expect(row('data.xyz')).toHaveAttribute('data-selected', 'true')
  await row('data.xyz').click({ button: 'right' })
  await expect(page.locator('.topos-menu:not([data-exiting]) [role="menuitem"]', { hasText: 'Open to the right' })).toHaveCount(0)
  await page.locator('.topos-menu:not([data-exiting]) .topos-menu-item', { hasText: 'Delete 2 items' }).click()
  await page.locator('.topos-dialog:not([data-exiting]) button[data-variant="danger"]').click()
  await expect(row('CRLF.md')).toHaveCount(0)
  await expect(row('data.xyz')).toHaveCount(0)
})

test('shows the outline of the current note and scrolls to a heading', async ({ app }) => {
  const { page } = app
  const filler = Array.from({ length: 60 }, (_, i) => `Line ${i}`).join('\n\n')
  await app.write('Outlined.md', `# Top\n\n${filler}\n\n## Bottom\n\nend\n`)
  await app.open('Outlined.md')
  const outline = page.locator('.topos-pane[data-area="right"][data-address="topos:note"] .topos-outline')
  await expect(outline.locator('.topos-row')).toHaveText(['Top', 'Bottom'])
  await outline.locator('.topos-row', { hasText: 'Bottom' }).click()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.type('X')
  await expect.poll(() => app.read('Outlined.md')).toContain('X## Bottom')
})

test('keeps actions at hand on the ribbon, in the order and choice of the person', async ({ app }) => {
  const { page } = app
  const items = page.locator('.topos-ribbon-item')
  const ids = () => items.evaluateAll((all) => all.map((item) => item.getAttribute('data-action')))
  await expect.poll(ids).toEqual(['app.palette', 'app.switcher', 'whiteboard.new', 'agent.open'])

  await page.locator('.topos-ribbon-item[data-action="app.switcher"] button').click()
  await expect(page.locator('.topos-palette')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.topos-palette')).toHaveCount(0)

  const drag = async (from: number, to: number) => {
    const [a, b] = [(await items.nth(from).boundingBox())!, (await items.nth(to).boundingBox())!]
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 })
    await page.mouse.up()
  }
  await drag(0, 1)
  await expect.poll(ids).toEqual(['app.switcher', 'app.palette', 'whiteboard.new', 'agent.open'])
  await drag(2, 0)
  await expect.poll(ids).toEqual(['whiteboard.new', 'app.switcher', 'app.palette', 'agent.open'])
  // letting go is not a click
  await expect(page.locator('.topos-pane[data-area="stage"][data-address$=".yoloboard"]')).toHaveCount(0)

  await items.nth(2).click({ button: 'right' })
  await page.locator('.topos-menu:not([data-exiting]) .topos-menu-item', { hasText: 'command palette' }).click()
  await expect.poll(ids).toEqual(['whiteboard.new', 'app.switcher', 'agent.open'])
  await expect.poll(() => app.read('.topos/config/ribbon.json').catch(() => '')).toContain('app.palette')

  await app.restart()
  const again = app.page.locator('.topos-ribbon')
  await expect(again.locator('.topos-ribbon-item')).toHaveCount(3)
  await again.click({ button: 'right', position: { x: 20, y: 300 } })
  await app.page.locator('.topos-menu:not([data-exiting]) .topos-menu-item', { hasText: 'Hide the ribbon' }).click()
  await expect(again).toHaveCount(0)
  // the settings move to the foot of the sidebar
  await expect(app.page.locator('.topos-dock-footer .topos-settings-button')).toBeVisible()
})

test('rebinds a hotkey in the settings', async ({ app }) => {
  const { page } = app
  await app.settings('hotkeys')
  await page.locator('.topos-hotkey-filter input').fill('search in all')
  await expect(page.locator('.topos-hotkey')).toHaveCount(1)
  const search = page.locator('.topos-hotkey[data-action="app.search"]')
  await search.getByRole('button', { name: 'Change' }).click()
  await page.keyboard.press('Alt+KeyK')
  await expect.poll(() => app.read('.topos/config/hotkeys.json').catch(() => '')).toContain('"app.search": "Alt+')
  await page.locator('.topos-hotkey-filter input').fill('')
  await page.locator('.topos-hotkey-filter [data-value="changed"]').click()
  await expect(page.locator('.topos-hotkey')).toHaveCount(1)
  // while keys are waited for, Escape is not the dialog's
  await search.getByRole('button', { name: 'Change' }).click()
  await page.keyboard.press('Escape')
  await expect(search.getByRole('button', { name: 'Change' })).not.toHaveAttribute('data-recording')
  await page.keyboard.press('Escape')
  await expect(page.locator('.topos-modal-page')).toHaveCount(0)
  await page.keyboard.press(`Alt+KeyK`)
  await expect(page.locator('.topos-pane[data-address="topos:search"]')).toBeVisible()
})

test('welcomes with the notes changed last when nothing is open', async ({ app }) => {
  const { page } = app
  const welcome = page.locator('.topos-stage .topos-welcome')
  await expect(welcome.locator('.topos-row').first()).toBeVisible()
  await welcome.locator('.topos-row[data-address="Target.md"]').click()
  await expect(stagePane(page, 'Target.md')).toBeVisible()
})

test('previews a link on hover as a float that goes when left, and pins one into the layout', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  const link = stagePane(page).locator('.topos-wikilink', { hasText: 'Target' })
  const float = page.locator('.topos-float:not([data-exiting])')
  await link.hover()
  await expect(float).toContainText('Target body.')
  await page.mouse.move(5, 500)
  await expect(float).toHaveCount(0)

  await link.hover()
  await expect(float).toContainText('Target body.')
  await float.getByRole('button', { name: 'Pin into the layout' }).click()
  await expect(float).toHaveCount(0)
  await expect(page.locator('.topos-dock[data-edge="right"] .topos-pane[data-address="Target.md"]')).toBeVisible()
})

test('acts on the focused tree row, not the open note, when a key is pressed in the tree', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  const row = page.locator('.topos-files .topos-row:not([data-exiting])[data-path="Target.md"]')
  await row.focus()
  await page.keyboard.press('F2')
  await expect(page.locator('.topos-dialog:not([data-exiting]) input')).toHaveValue('Target.md')
  await page.keyboard.press('Escape')
  // in the editor, F2 renames the note being edited
  await editor(page).click()
  await page.keyboard.press('F2')
  await expect(page.locator('.topos-dialog:not([data-exiting]) input')).toHaveValue('Welcome.md')
})

test('keeps two tabs on one note in step, and saves their edits as one file', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await app.open('Target.md', { newTab: true })
  await caretAfter(page, 'Target body.')
  await page.keyboard.type(' typed in the second tab')
  // back in the first tab, the same text is there
  await page.locator('.topos-tabbar[data-area="stage"] [data-address="Target.md"]').first().click()
  await expect(editor(page)).toContainText('typed in the second tab')
  await caretAfter(page, 'typed in the second tab')
  await page.keyboard.type(' and the first')
  await expect.poll(() => app.read('Target.md')).toContain('typed in the second tab and the first')
})

test('shows the current note’s word count in the status bar', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await expect(page.locator('.topos-statusbar-meta')).toHaveText(/\d+ (words|字)/)
})

test('opens an empty tab that the new note takes the place of', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await page.locator('.topos-tabbar[data-area="stage"]').getByRole('button', { name: 'New tab' }).click()
  await expect(stagePane(page, 'topos:new').locator('.topos-welcome')).toBeVisible()
  await page.locator('.topos-dock[data-edge="left"]').getByRole('button', { name: 'New note' }).click()
  await expect(stagePane(page, 'Untitled.md')).toBeVisible()
  await expect(page.locator('.topos-tabbar[data-area="stage"] .topos-tab')).toHaveCount(2)
})

test('names a new note by its title, and goes on to the text', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await page.keyboard.press('ControlOrMeta+n')
  const title = stagePane(page).getByRole('textbox', { name: 'Note title' })
  await expect(title).toBeFocused()
  // it reads as text on the page, without a field's frame
  await expect(title).toHaveCSS('box-shadow', 'none')
  await page.keyboard.type('Fresh')
  await page.keyboard.press('Enter')
  await expect(editor(page)).toBeFocused()
  await expect(stagePane(page, 'Fresh.md')).toBeVisible()
  await page.keyboard.type('First words')
  await expect.poll(() => app.read('Fresh.md').catch(() => '')).toBe('First words')
  await expect(app.read('Untitled.md')).rejects.toThrow()
})

test('renames a note by its title with the links to it, and keeps a name it cannot use', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  const title = stagePane(page).getByRole('textbox', { name: 'Note title' })
  await expect(title).toHaveValue('Target')
  await title.fill('Welcome')
  await title.press('Enter')
  await expect(stagePane(page).getByRole('alert')).toContainText('already a note')
  await expect(title).toHaveValue('Welcome')
  await title.fill('a/b')
  await title.press('Enter')
  await expect(stagePane(page).getByRole('alert')).toContainText('cannot')
  await expect(title).toBeFocused()
  await title.press('Escape')
  await expect(title).toHaveValue('Target')
  await title.fill('Goal')
  await title.press('Enter')
  await expect.poll(() => app.read('Welcome.md')).toContain('[[Goal]]')
  // the file's own text is not touched
  expect(await app.read('Goal.md')).toBe(VAULT['Target.md'])
})

test('names the note in the breadcrumb once its title has scrolled away', async ({ app }) => {
  const { page } = app
  await app.write('notes/Long.md', Array.from({ length: 120 }, (_, i) => `Line ${i}`).join('\n\n'))
  await app.open('notes/Long.md')
  const crumb = stagePane(page).locator('.topos-pane-crumb[data-own]')
  await expect(crumb).toHaveCSS('opacity', '0')
  await stagePane(page)
    .locator('.cm-scroller')
    .first()
    .evaluate((el) => el.scrollTo(0, 600))
  await expect(crumb).toHaveCSS('opacity', '1')
})

test('sorts the file tree by last change, and folds every folder', async ({ app }) => {
  const { page } = app
  const files = page.locator('.topos-files .topos-row[data-kind="file"]')
  await app.write('zz-latest.md', 'x')
  await expect(page.locator('.topos-files .topos-row:not([data-exiting])[data-path="zz-latest.md"]')).toBeVisible()
  await page.getByRole('button', { name: /^Sorted by name/ }).click()
  await expect(files.and(page.locator('[aria-level="1"]')).first()).toHaveAttribute('data-path', 'zz-latest.md')
  await page.getByRole('button', { name: 'Fold all folders' }).click()
  await expect(page.locator('.topos-files .topos-row[aria-level="2"]')).toHaveCount(0)
})

test('hides a side dock whole and brings it back', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await page.getByRole('button', { name: 'Collapse the left sidebar' }).click()
  await expect(page.locator('.topos-files')).not.toBeInViewport()
  await page.getByRole('button', { name: 'Expand the left sidebar' }).click()
  await expect(page.locator('.topos-files')).toBeInViewport()
})

test('shows a hidden dock while the pointer is at the edge of the window', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await page.getByRole('button', { name: 'Collapse the left sidebar' }).click()
  const dock = page.locator('.topos-dock[data-edge="left"]')
  await expect(dock).not.toBeInViewport()
  await page.mouse.move(300, 300)
  await page.mouse.move(2, 300)
  await expect(dock).toHaveAttribute('data-state', 'float')
  await dock.locator('.topos-row[data-path="Welcome.md"]').click()
  await expect(stagePane(page, 'Welcome.md')).toBeVisible()
  await page.mouse.move(600, 300)
  await expect(dock).toHaveAttribute('data-state', 'hidden')
})

test('turns a dock back from where it is when toggled halfway', async ({ app }) => {
  const { page } = app
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await app.open('Target.md')
  // positions of the dock's inner edge on every frame: closed, then opened again on the way out
  const { open, edges } = await page.evaluate(async () => {
    const dock = document.querySelector('.topos-dock[data-edge="left"]')!
    const toggle = document.querySelector<HTMLElement>('.topos-dock-toggle[data-edge="left"] button')!
    const seen: { edge: number; at: number }[] = []
    const open = dock.getBoundingClientRect().right
    let back = false
    const frame = () => new Promise((done) => requestAnimationFrame(done))
    toggle.click()
    for (let i = 0; i < 60; i++) {
      await frame()
      const edge = dock.getBoundingClientRect().right
      seen.push({ edge, at: performance.now() })
      // by where it is, not after so many frames: a slow machine draws few of them
      if (!back && edge < open - 20) {
        back = true
        toggle.click()
      }
    }
    return { open, edges: seen }
  })
  const turned = Math.min(...edges.map(({ edge }) => edge))
  expect(turned).toBeGreaterThan(0)
  expect(turned).toBeLessThan(open - 10)
  expect(edges.at(-1)!.edge).toBeCloseTo(open, 0)
  // no frame jumps further than the spring's top speed allows
  const excess = edges.slice(1).map(({ edge, at }, i) => {
    const before = edges[i]!
    return Math.abs(edge - before.edge) - 120 * Math.max(1, (at - before.at) / 16)
  })
  expect(Math.max(...excess)).toBeLessThan(0)
})

test('grows a page out of a backlink, and leaves nothing behind', async ({ app }) => {
  const { page } = app
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await app.open('Target.md')
  await page.locator('.topos-backlinks .topos-result[data-path="Welcome.md"] .topos-row').click()
  await expect(page.locator('.topos-expand-paper')).toHaveCount(1)
  await expect(stagePane(page, 'Welcome.md')).toHaveCSS('opacity', '1')
  await expect(page.locator('.topos-expand-paper, .topos-expand-title, .topos-stage .topos-pane[data-exiting]')).toHaveCount(0)
  await expect(editor(page)).toContainText('Last line.')
})

test('turns a hover preview into a sheet beside the note', async ({ app }) => {
  const { page } = app
  await app.open('Welcome.md')
  await stagePane(page).locator('.topos-wikilink', { hasText: 'Target' }).hover()
  const float = page.locator('.topos-float:not([data-exiting])')
  await float.getByRole('button', { name: 'Open beside' }).click()
  await expect(float).toHaveCount(0)
  await expect(page.locator('.topos-stage .topos-stack')).toHaveCount(2)
  await expect(stagePane(page, 'Welcome.md')).toBeVisible()
  await expect(stagePane(page, 'Target.md')).toHaveCSS('opacity', '1')
})

test('sorts tabs while one is dragged, and puts it back on Escape', async ({ app }) => {
  const { page } = app
  await app.open('Target.md')
  await app.open('Welcome.md', { newTab: true })
  await app.open('notes/Second.md', { newTab: true })
  const order = () =>
    page.locator('.topos-tabbar[data-area="stage"] .topos-tab').evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute('data-address')))
  expect(await order()).toEqual(['Target.md', 'Welcome.md', 'notes/Second.md'])
  const tab = page.locator('.topos-tab[data-address="notes/Second.md"]')
  const first = (await page.locator('.topos-tab[data-address="Target.md"]').boundingBox())!
  const grab = async () => {
    const box = (await tab.boundingBox())!
    await page.mouse.move(box.x + 20, box.y + 15)
    await page.mouse.down()
    await page.mouse.move(first.x + 10, box.y + 18, { steps: 8 })
  }
  await grab()
  // the others give way before it is let go
  expect(await order()).toEqual(['notes/Second.md', 'Target.md', 'Welcome.md'])
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect(await order()).toEqual(['Target.md', 'Welcome.md', 'notes/Second.md'])
  await expect(page.locator('.topos-held-tab')).toHaveCount(0)
  await grab()
  await page.mouse.up()
  expect(await order()).toEqual(['notes/Second.md', 'Target.md', 'Welcome.md'])
  await expect(page.locator('.topos-held-tab')).toHaveCount(0)
  await expect(tab).toBeVisible()
})

test('marks the heading being read in the outline', async ({ app }) => {
  const { page } = app
  const part = (name: string) => `## ${name}\n\n${Array.from({ length: 40 }, (_, i) => `${name} ${i}`).join('\n\n')}\n\n`
  await app.write('Long.md', ['One', 'Two', 'Three'].map(part).join(''))
  await app.open('Long.md')
  const current = page.locator('.topos-outline .topos-row[aria-current]')
  const scroller = stagePane(page).locator('.cm-scroller').first()
  await scroller.hover()
  await page.mouse.wheel(0, 400)
  await expect(current).toHaveText('One')
  // a heading clicked is the one being read, though it lands in the middle of the page
  await page.locator('.topos-outline .topos-row', { hasText: 'Three' }).click()
  await expect(current).toHaveText('Three')
  await scroller.evaluate((element) => element.dispatchEvent(new WheelEvent('wheel')))
  await scroller.evaluate((element) => (element.scrollTop = 300))
  await expect(current).toHaveText('One')
})

test('puts the docks away in a narrow window, and brings them out over the page', async ({ app }) => {
  const { page } = app
  test.skip(app.kind === 'desktop', 'resizes the browser page')
  await app.open('Target.md')
  const dock = (edge: string) => page.locator(`.topos-dock[data-edge="${edge}"]`)
  await page.setViewportSize({ width: 900, height: 700 })
  await expect(dock('left')).toHaveAttribute('data-state', 'open')
  await expect(dock('right')).toHaveAttribute('data-state', 'hidden')
  await page.setViewportSize({ width: 640, height: 700 })
  await expect(dock('left')).toHaveAttribute('data-state', 'hidden')
  await page.getByRole('button', { name: 'Expand the left sidebar' }).click()
  await expect(dock('left')).toHaveAttribute('data-state', 'float')
  await page.locator('.topos-files .topos-row:not([data-exiting])[data-path="Welcome.md"]').click()
  await expect(stagePane(page, 'Welcome.md')).toBeVisible()
  await expect(dock('left')).toHaveAttribute('data-state', 'hidden')
  await page.getByRole('button', { name: 'Expand the right sidebar' }).click()
  await expect(dock('right')).toHaveAttribute('data-state', 'float')
  await page.keyboard.press('Escape')
  await expect(dock('right')).toHaveAttribute('data-state', 'hidden')
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect(dock('left')).toHaveAttribute('data-state', 'open')
  await expect(dock('right')).toHaveAttribute('data-state', 'open')
})

test('names the vault, and says nothing of the connection while it is there', async ({ app }) => {
  const { page } = app
  await expect(page.locator('.topos-vault-title')).toHaveText(app.vault.split('/').at(-1)!)
  await expect(page.locator('.topos-vault-status')).toHaveCount(0)
})

test('shows links in the properties as links, and follows them', async ({ app }) => {
  const { page } = app
  await app.write('Clip.md', '---\nsource: https://example.com/a\nauthor:\n  - "[[Target]]"\n---\n\nText\n')
  await app.open('Clip.md')
  const properties = stagePane(page, 'Clip.md').locator('.om-props')
  await expect(properties.locator('.om-link')).toHaveText('https://example.com/a')
  await expect(properties.locator('.om-prop-kind svg')).toHaveCount(2)
  await properties.locator('.topos-wikilink', { hasText: 'Target' }).click()
  await expect(stagePane(page, 'Target.md')).toBeVisible()
})

test('has a new tab when nothing is open, which what is opened takes over', async ({ app }) => {
  const { page } = app
  const tabs = page.locator('.topos-tabbar[data-area="stage"] .topos-tab')
  await expect(tabs).toHaveText(['New tab'])
  await expect(tabs.getByRole('button')).toHaveCount(0)
  await app.open('Target.md', { newTab: true })
  await expect(tabs).toHaveText(['Target'])
  await expect(stagePane(page).getByRole('button', { name: 'Back' })).toBeDisabled()
  await page.getByRole('button', { name: 'Close Target' }).click()
  await expect(tabs).toHaveText(['New tab'])
  await page.keyboard.press('ControlOrMeta+Shift+t')
  await expect(tabs).toHaveText(['Target'])
})

/** A note of many sections, each long enough that what is off screen is measured only when reached. */
const longNote = (sections: number) =>
  Array.from({ length: sections }, (_, i) => `## Part ${i}\n\n${`Sentence of part ${i}. `.repeat(60)}\n\n- one\n- two\n`).join('\n')

test('comes back to where a long note was left, after going back and after a restart', async ({ app }) => {
  await app.write('Long.md', longNote(40))
  await app.open('Long.md')
  const scroller = () => stagePane(app.page, 'Long.md').locator('.cm-scroller').first()
  for (const top of [1200, 2400, 3600]) {
    await scroller().evaluate((element, to) => (element.scrollTop = to), top)
    await app.page.waitForTimeout(120)
  }
  /** The first line in sight, and how far it is from the top. */
  const reading = () =>
    scroller().evaluate((element) => {
      const edge = element.getBoundingClientRect().top
      const line = [...element.querySelectorAll('.cm-line')].find(
        (candidate) => candidate.textContent!.trim() && candidate.getBoundingClientRect().bottom > edge + 1,
      )!
      return `${line.textContent!.slice(0, 24)} @${Math.round((line.getBoundingClientRect().top - edge) / 6)}`
    })
  const left = await reading()
  await app.open('Target.md')
  await expect
    .poll(() =>
      stagePane(app.page, 'Target.md')
        .locator('.cm-scroller')
        .first()
        .evaluate((element) => element.scrollTop),
    )
    .toBe(0)
  await app.page.keyboard.press('ControlOrMeta+[')
  await expect(stagePane(app.page, 'Long.md')).toBeVisible()
  await expect.poll(reading).toBe(left)
  await app.page.waitForTimeout(800)
  await app.restart()
  await expect(stagePane(app.page, 'Long.md')).toBeVisible()
  await expect.poll(reading).toBe(left)
})

test('opens the next note at its start after a jump from the outline', async ({ app }) => {
  const { page } = app
  await app.write('Long.md', longNote(30))
  await app.write('Other.md', longNote(20))
  await app.open('Long.md')
  await page.locator('.topos-outline .topos-row', { hasText: 'Part 12' }).click()
  await expect
    .poll(() =>
      stagePane(page)
        .locator('.cm-scroller')
        .first()
        .evaluate((element) => element.scrollTop),
    )
    .toBeGreaterThan(500)
  await app.open('Other.md')
  await page.waitForTimeout(400)
  expect(
    await stagePane(page, 'Other.md')
      .locator('.cm-scroller')
      .first()
      .evaluate((element) => element.scrollTop),
  ).toBe(0)
})

test('opens no preview of a link that was followed, and keeps one that is hovered', async ({ app }) => {
  const { page } = app
  await app.write('Long.md', longNote(30))
  await app.write('Links.md', `${'Line\n\n'.repeat(9)}See [[Long]].\n`)
  await app.open('Links.md')
  const link = stagePane(page).locator('.topos-wikilink')
  const float = page.locator('.topos-float:not([data-exiting])')
  await link.hover()
  await expect(float).toContainText('Part 0')
  await page.waitForTimeout(900)
  await expect(float).toHaveCount(1)
  await page.mouse.move(700, 5)
  await expect(float).toHaveCount(0)
  await link.click()
  await expect(stagePane(page, 'Long.md')).toBeVisible()
  await page.waitForTimeout(1000)
  await expect(float).toHaveCount(0)
})

test('has the caret in the text of a note opened by name or by a link', async ({ app }) => {
  const { page } = app
  await app.write('Empty.md', '')
  await expect(page.locator('.topos-files .topos-row:not([data-exiting])[data-path="Empty.md"]')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+o')
  await page.locator('.topos-palette-input').fill('Empty')
  await page.keyboard.press('Enter')
  await expect(editor(page)).toBeFocused()
  await page.keyboard.type('Go to [[Nowhere yet]] ')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await stagePane(page).locator('.topos-wikilink').click()
  await expect(stagePane(page, 'Nowhere yet.md')).toBeVisible()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.type('written')
  await expect.poll(() => app.read('Nowhere yet.md').catch(() => null)).toBe('written')
})

test('takes back a deletion and a move', async ({ app }) => {
  const { page } = app
  const row = (path: string) => page.locator(`.topos-files .topos-row:not([data-exiting])[data-path="${path}"]`)
  await app.write('Folder/Inside.md', 'inside')
  await row('Target.md').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(row('Target.md')).toHaveCount(0)
  await page.locator('.topos-notice').getByRole('button', { name: 'Undo' }).click()
  await expect(row('Target.md')).toBeVisible()
  await row('Target.md').dragTo(row('Folder'))
  await expect(row('Folder/Target.md')).toBeVisible()
  await row('Folder').focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(row('Target.md')).toBeVisible()
  await expect(row('Folder/Target.md')).toHaveCount(0)
})

test('formats the selection by key, pairs brackets, and lists the formats in the palette', async ({ app }) => {
  const { page } = app
  await app.write('Plain.md', 'word')
  await app.open('Plain.md')
  await editor(page).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+b')
  await expect.poll(() => app.read('Plain.md')).toBe('**word**')
  await page.keyboard.press('ControlOrMeta+b')
  await page.keyboard.press('ControlOrMeta+i')
  await expect.poll(() => app.read('Plain.md')).toBe('*word*')
  await page.keyboard.press('ControlOrMeta+i')
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('url')
  await expect.poll(() => app.read('Plain.md')).toBe('[word](url)')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('(')
  await expect.poll(() => app.read('Plain.md')).toBe('([word](url))')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+p')
  await page.keyboard.type('Strikethrough')
  await page.keyboard.press('Enter')
  await expect.poll(() => app.read('Plain.md')).toBe('~~([word](url))~~')
})

test('keeps the tab in front in sight among many, and closes the others from its menu', async ({ app }) => {
  const { page } = app
  for (let i = 0; i < 14; i++) await app.write(`Note ${i}.md`, `note ${i}`)
  for (let i = 0; i < 14; i++) await app.open(`Note ${i}.md`, { newTab: true })
  const bar = page.locator('.topos-tabbar[data-area="stage"]')
  const front = bar.locator('.topos-tab[data-active]')
  await expect(front).toContainText('Note 13')
  await expect(front).toBeInViewport({ ratio: 0.95 })
  await expect(bar.getByRole('button', { name: 'New tab' })).toBeInViewport({ ratio: 0.95 })
  await front.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close others' }).click()
  await expect(bar.locator('.topos-tab')).toHaveCount(1)
  await expect(front).toContainText('Note 13')
})

test('keeps the close buttons under the pointer while tabs are closed one after another, and lists every tab', async ({ app }) => {
  const { page } = app
  for (let i = 0; i < 12; i++) await app.write(`Note ${i}.md`, `note ${i}`)
  for (let i = 0; i < 12; i++) await app.open(`Note ${i}.md`, { newTab: true })
  const tabs = page.locator('.topos-tabbar[data-area="stage"] .topos-tab')
  const width = async () => Math.round((await tabs.nth(1).boundingBox())!.width)
  await tabs.nth(1).hover()
  const narrow = await width()
  expect(narrow).toBeLessThan(180)
  const close = (await tabs.nth(1).locator('.topos-tab-close').boundingBox())!
  await page.mouse.move(close.x + close.width / 2, close.y + close.height / 2)
  for (const left of [11, 10, 9]) {
    await page.mouse.down()
    await page.mouse.up()
    await expect(tabs).toHaveCount(left)
  }
  await expect(tabs.first()).toContainText('Note 0')
  expect(Math.abs((await width()) - narrow)).toBeLessThanOrEqual(1)
  await page.mouse.move(600, 500)
  await expect.poll(width).toBeGreaterThan(narrow)

  await page.getByRole('button', { name: 'All tabs' }).click()
  await page.getByRole('menuitem', { name: 'Note 0' }).click()
  await expect(stagePane(page, 'Note 0.md')).toBeVisible()
  await tabs.first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Split down' }).click()
  await expect(page.locator('.topos-stage .topos-split[data-direction="column"] > .topos-split-child')).toHaveCount(2)
})

test('gives the closed last tab’s room to the others at once', async ({ app }) => {
  const { page } = app
  for (let i = 0; i < 6; i++) await app.write(`Note ${i}.md`, `note ${i}`)
  for (let i = 0; i < 6; i++) await app.open(`Note ${i}.md`, { newTab: true })
  const tabs = page.locator('.topos-tabbar[data-area="stage"] .topos-tab')
  await tabs.last().hover()
  const before = (await tabs.last().boundingBox())!.width
  await tabs.last().locator('.topos-tab-close').click()
  await expect(tabs).toHaveCount(5)
  await expect.poll(async () => (await tabs.last().boundingBox())!.width).toBeGreaterThan(before)
})

test('fits a long title to its lines after the window became narrower and the right dock gave way', async ({ app }) => {
  const { page } = app
  const long = 'A rather long name of a note that takes more than one line of a narrow page.md'
  await app.write(long, 'text')
  await page.setViewportSize({ width: 1280, height: 820 })
  await app.open(long)
  await page.locator('.topos-tab[data-active]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Split right' }).click()
  await page.setViewportSize({ width: 1000, height: 820 })
  await expect(page.locator('.topos-dock[data-edge="right"]')).toHaveAttribute('data-state', 'hidden')
  const spare = () =>
    page.locator('.topos-stage .topos-note-title textarea').evaluateAll((titles) =>
      titles.map((title) => {
        const { style } = title as HTMLElement
        const height = (title as HTMLElement).offsetHeight
        const set = style.height
        style.height = '0'
        const needed = title.scrollHeight
        style.height = set
        return height - needed
      }),
    )
  await expect.poll(spare).toEqual([0, 0])
})

test('switches a note to reading and back in place, and counts its backlinks in the status bar', async ({ app }) => {
  const { page } = app
  await app.write('Mark.md', 'Some **bold** words')
  await app.open('Mark.md')
  const tabs = page.locator('.topos-tabbar[data-area="stage"] .topos-tab')
  const bar = page.locator('.topos-statusbar')
  const header = stagePane(page).locator('.topos-pane-header')
  await expect(bar.locator('[data-item="backlinks"]')).toHaveText('0 backlinks')
  await expect(editor(page)).toHaveAttribute('contenteditable', 'true')

  await header.getByRole('button', { name: 'Reading' }).click()
  await expect(editor(page)).toHaveAttribute('contenteditable', 'false')
  await expect(editor(page)).toHaveText('Some bold words')
  await expect(tabs).toHaveCount(1)
  await expect(page.locator('.topos-stage .topos-stack')).toHaveCount(1)

  // the tab goes on in the mode it is in, and comes back in it
  await app.open('Target.md')
  await expect(editor(page)).toHaveAttribute('contenteditable', 'false')
  await expect(bar.locator('[data-item="backlinks"]')).toHaveText('1 backlinks')
  await page.waitForTimeout(800)
  await app.restart()
  await expect(editor(app.page)).toHaveAttribute('contenteditable', 'false')

  await app.page.keyboard.press('ControlOrMeta+e')
  await expect(editor(app.page)).toHaveAttribute('contenteditable', 'true')
  await app.page.locator('.topos-statusbar [data-item="mode"]').click()
  await app.page.getByRole('menuitem', { name: 'Source' }).click()
  await expect(editor(app.page)).toContainText('# Target')
  await expect(editor(app.page)).toHaveAttribute('contenteditable', 'true')
})

test('breaks the lines of properties at the same places in editing and reading', async ({ app }) => {
  const { page } = app
  await app.write('Clip.md', `---\nsource: https://example.com/${'word-'.repeat(60)}\n---\n\nText\n`)
  await app.open('Clip.md')
  const value = stagePane(page).locator('.om-prop-value')
  const width = async () => (await value.boundingBox())!.width
  const editing = await width()
  await stagePane(page).locator('.topos-pane-header').getByRole('button', { name: 'Reading' }).click()
  await expect(editor(page)).toHaveAttribute('contenteditable', 'false')
  expect(await width()).toBe(editing)
})

test('fills the window: the pages reach its bottom, and the word count sits in its corner, clear of the last backlink', async ({ app }) => {
  const { page } = app
  for (let i = 0; i < 20; i++) await app.write(`From ${i}.md`, 'See [[Target]].')
  await app.open('Target.md')
  const box = async (css: string) => (await page.locator(css).first().boundingBox())!
  const bottom = (area: { y: number; height: number }) => Math.round(area.y + area.height)
  const window = bottom(await box('.topos-workbench'))
  await expect(page.locator('.topos-statusbar')).toBeVisible()
  expect(bottom(await box('.topos-sheet'))).toBe(window)
  expect(bottom(await box('.topos-statusbar'))).toBe(window)
  const count = await box('.topos-statusbar')
  expect(Math.round(count.x + count.width)).toBe(page.viewportSize()!.width)
  const last = page.locator('.topos-dock[data-edge="right"] .topos-result').last()
  await last.scrollIntoViewIfNeeded()
  await page.locator('.topos-dock[data-edge="right"] .topos-pane-body').evaluate((body) => (body.scrollTop = body.scrollHeight))
  expect(bottom((await last.boundingBox())!)).toBeLessThanOrEqual(Math.round(count.y))
})

test('switches to a note by its alias, lists the ones looked at last, and creates one that is missing', async ({ app }) => {
  const { page } = app
  await app.write('Spaced repetition.md', '---\naliases: [SRS, spacing]\n---\n')
  await app.open('Target.md')
  await app.open('Welcome.md')
  const options = page.locator('.topos-palette [role="option"]')
  await page.keyboard.press('ControlOrMeta+o')
  await expect(options.first()).toContainText('Target')
  await page.keyboard.type('srs')
  await expect(options).toHaveCount(1)
  await expect(options).toContainText('Spaced repetition')
  await page.keyboard.press('Enter')
  await expect(stagePane(page, 'Spaced repetition.md')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+o')
  await page.keyboard.type('Not here yet')
  await expect(options).toContainText('New note')
  await page.keyboard.press('Enter')
  await expect(stagePane(page, 'Not here yet.md')).toBeVisible()
  await expect(editor(page)).toBeFocused()
})

test('writes a link to a file dropped on the text', async ({ app }) => {
  const { page } = app
  await app.write('Empty.md', '')
  await app.open('Empty.md')
  await page.locator('.topos-files .topos-row:not([data-exiting])[data-path="Target.md"]').dragTo(editor(page))
  await expect.poll(() => app.read('Empty.md')).toBe('[[Target]]')
})

test('shows the note in front in a long tree, opening its folder', async ({ app }) => {
  const { page } = app
  for (let i = 0; i < 40; i++) await app.write(`A/Note ${i}.md`, '')
  await app.write('Z/Deep/Last.md', '')
  const row = (path: string) => page.locator(`.topos-files .topos-row:not([data-exiting])[data-path="${path}"]`)
  // numbers sort as numbers
  await expect(row('A/Note 2.md').locator('xpath=following-sibling::*[1]')).toHaveAttribute('data-path', 'A/Note 3.md')
  await row('Z').click()
  await expect(row('Z/Deep/Last.md')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+o')
  await page.keyboard.type('Last')
  await page.keyboard.press('Enter')
  await expect(row('Z/Deep/Last.md')).toBeInViewport()
})

test('goes through search results by key, and shows the rest of them', async ({ app }) => {
  const { page } = app
  await app.write('Many.md', Array.from({ length: 9 }, (_, i) => `needle ${i}`).join('\n\n'))
  await page.keyboard.press('ControlOrMeta+Shift+f')
  await page.keyboard.type('needle')
  const snippets = page.locator('.topos-search .topos-snippet')
  await expect(snippets).toHaveCount(5)
  await page.locator('.topos-search').getByRole('button', { name: '4 more' }).click()
  await expect(snippets).toHaveCount(9)
  await page.locator('.topos-search-field input').focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(snippets.nth(1)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(editor(page)).toBeFocused()
  await page.keyboard.type('X')
  await expect.poll(() => app.read('Many.md')).toContain('Xneedle 1')
})

test('folds a callout written folded, and opens it by its title', async ({ app }) => {
  await app.write('Fold.md', 'Top\n\n> [!note]- Closed\n> hidden words\n\n> [!note]+ Open\n> shown words\n')
  await app.open('Fold.md')
  const text = editor(app.page)
  await expect(text).toContainText('shown words')
  await expect(text).not.toContainText('hidden words')
  await text.locator('.om-callout-h', { hasText: 'Closed' }).click()
  await expect(text).toContainText('hidden words')
  await text.locator('.om-callout-h', { hasText: 'Open' }).click()
  await expect(text).not.toContainText('shown words')
  expect(await app.read('Fold.md')).toContain('> [!note]- Closed\n> hidden words')
})

test('tells a link to a note that does not exist, until it does', async ({ app }) => {
  await app.write('Links.md', 'Top\n\n[[Target]] and [[Later]]')
  await app.open('Links.md')
  const fresh = editor(app.page).locator('.topos-wikilink-new')
  await expect(fresh).toHaveText('Later')
  await app.write('Later.md', '')
  await expect(fresh).toHaveCount(0)
})

test('draws the formulas of an embedded note', async ({ app }) => {
  await app.write('Formula.md', 'Euler: $e^{i\\pi}$')
  await app.write('Host.md', 'Top\n\n![[Formula]]')
  await app.open('Host.md')
  await expect(editor(app.page).locator('.topos-embed math')).toHaveCount(1)
})

test('goes from the title to the text below the properties, and stays in a title that is taken', async ({ app }) => {
  const { page } = app
  await app.write('Props.md', '---\nstatus: ok\n---\nBody')
  await app.open('Props.md')
  const title = stagePane(page, 'Props.md').locator('.topos-note-title textarea')
  await title.click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('New ')
  await expect.poll(() => app.read('Props.md')).toBe('---\nstatus: ok\n---\nNew Body')
  await title.fill('Target')
  await page.keyboard.press('Enter')
  await expect(page.locator('.topos-note-title-error')).toBeVisible()
  await expect(title).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(title).toHaveValue('Props')
})

test('looks as the appearance settings say, at once and after a restart @smoke', async ({ app }) => {
  await app.open('Welcome.md')
  await expect(editor(app.page)).toBeVisible()
  const look = () =>
    app.page.evaluate(() => {
      const text = document.querySelector<HTMLElement>('.topos-stage .cm-content')
      if (!text) return undefined
      return {
        dark: getComputedStyle(document.body).colorScheme === 'dark',
        size: getComputedStyle(text).fontSize,
        width: getComputedStyle(text).maxWidth,
      }
    })
  const before = (await look())!
  expect(before).toMatchObject({ size: '16px', width: '656px' })
  const settings = await app.settings('appearance')
  // by place, not name: the desktop app speaks the system's language
  const choose = (setting: number, option: number) =>
    settings.locator('.topos-settings-body .topos-setting').nth(setting).getByRole('radio').nth(option).click()
  await choose(0, before.dark ? 1 : 2)
  await choose(1, 4)
  await choose(2, 2)
  const after = { dark: !before.dark, size: '18px', width: 'none' }
  await expect.poll(look).toEqual(after)
  await expect.poll(() => app.read('.topos/config/appearance.json').catch(() => '')).toContain('"noteWidth": "full"')
  await settings.keyboard.press('Escape')
  // the layout is saved a moment after it changes
  await app.page.waitForTimeout(800)
  await app.restart()
  await expect(stagePane(app.page, 'Welcome.md')).toBeVisible()
  await expect.poll(look).toEqual(after)
})

test('scrolls a note apart from the main thread: nothing around it clips to rounded corners', async ({ app }) => {
  await app.open('Welcome.md')
  await expect(editor(app.page)).toBeVisible()
  const clipping = await stagePane(app.page)
    .locator('.cm-scroller')
    .first()
    .evaluate((scroller) => {
      const found: string[] = []
      for (let el: Element | null = scroller; el; el = el.parentElement) {
        const style = getComputedStyle(el)
        if (style.overflow !== 'visible' && /[1-9]/.test(style.borderRadius)) found.push(el.className)
      }
      return found
    })
  expect(clipping).toEqual([])
})
