#!/usr/bin/env node
/**
 * Look at the built app: start the built server on a vault, open the web
 * client in Chromium, run some actions, save a screenshot and print what the
 * page logged. Run `pnpm build` first.
 *
 *   node scripts/inspect.mjs [--vault <dir>] [--data <dir>] [--out <png>] [--size 1200x760] [--scheme light|dark] [--page app|gallery] [action ...]
 *
 * `--page gallery` opens the control gallery (apps/client/gallery.html) instead
 * of the app and screenshots the whole page.
 *
 * Actions run in order:
 *   open=<vault path>   open a file from the file tree and wait for its view
 *   click=<selector>    click an element (right=<selector> right-clicks)
 *   type=<text>         type into the focused element
 *   press=<key>         press a key, e.g. press=ControlOrMeta+p
 *   wait=<ms>           wait
 *   eval=<js>           evaluate an expression in the page and print the result
 *   shot=<png>          save a screenshot now (the final one goes to --out)
 *
 * The keys of model providers are kept in --data, test-results/data by default.
 * The vault defaults to ./dev-vault. Files are edited for real: point it at a
 * scratch copy when the actions change things.
 */
import { mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from '@playwright/test'

const repo = resolve(import.meta.dirname, '..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    vault: { type: 'string', default: join(repo, 'dev-vault') },
    data: { type: 'string', default: join(repo, 'test-results/data') },
    out: { type: 'string', default: join(repo, 'test-results/inspect.png') },
    size: { type: 'string', default: '1200x760' },
    scheme: { type: 'string', default: 'light' },
    page: { type: 'string', default: 'app' },
  },
})

const { startHost } = await import(join(repo, 'apps/server/dist/index.mjs'))
const host = await startHost({
  vault: resolve(values.vault),
  data: resolve(values.data),
  port: 0,
  token: 'inspect',
  staticDir: join(repo, 'apps/client/dist'),
})
const [width, height] = values.size.split('x').map(Number)
const browser = await chromium.launch()
if (values.scheme !== 'light' && values.scheme !== 'dark') throw new Error(`--scheme must be light or dark, not "${values.scheme}"`)
const page = await browser.newPage({ viewport: { width, height }, colorScheme: values.scheme })
const logs = []
page.on('console', (message) => logs.push(`[${message.type()}] ${message.text()}`))
page.on('pageerror', (error) => logs.push(`[pageerror] ${error.stack ?? error.message}`))

const shot = async (path) => {
  await mkdir(dirname(resolve(path)), { recursive: true })
  await page.screenshot({ path, fullPage: values.page === 'gallery' })
  console.log(`screenshot: ${resolve(path)}`)
}

try {
  if (values.page === 'gallery') {
    await page.goto(new URL('/gallery.html', host.signInUrl).href)
    await page.locator('.topos-gallery').waitFor()
  } else {
    await page.goto(host.signInUrl)
    await page.locator('.topos-workbench').waitFor()
  }
  for (const action of positionals) {
    const split = action.indexOf('=')
    const kind = split < 0 ? action : action.slice(0, split)
    const arg = split < 0 ? '' : action.slice(split + 1)
    switch (kind) {
      case 'open':
        await page.locator('.topos-dock-tab[data-address="/"] button').click()
        await page.locator(`.topos-files .topos-row[data-path="${arg}"]`).click()
        await page.locator(`.topos-pane[data-area="stage"][data-address="${arg}"]:not([hidden])`).waitFor()
        break
      case 'click':
        await page.locator(arg).first().click()
        break
      case 'right':
        await page.locator(arg).first().click({ button: 'right' })
        break
      case 'type':
        await page.keyboard.type(arg)
        break
      case 'press':
        await page.keyboard.press(arg)
        break
      case 'wait':
        await page.waitForTimeout(Number(arg))
        break
      case 'eval':
        console.log(JSON.stringify(await page.evaluate(arg), null, 2))
        break
      case 'shot':
        await shot(arg)
        break
      default:
        throw new Error(`unknown action "${kind}"`)
    }
  }
  await page.waitForTimeout(300)
  await shot(values.out)
} finally {
  if (logs.length) console.log(logs.join('\n'))
  await browser.close()
  await host.stop()
}
