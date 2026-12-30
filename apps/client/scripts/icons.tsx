// Draws every icon file outside the interface from the one `Logo` in @topos/ui.
// Run it after changing the logo: pnpm icons
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { renderToStaticMarkup } from 'react-dom/server'
import { Logo } from '../../../packages/ui/src/Logo.tsx'

const root = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url))
const logo = (size: number) => renderToStaticMarkup(<Logo size={size} />)

const browser = await chromium.launch()
const page = await browser.newPage()

/** A square PNG of `size`, with the logo `drawn` wide in its middle. */
async function png(path: string, size: number, drawn = size, background = 'transparent'): Promise<void> {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(
    `<body style="margin:0;height:100vh;display:grid;place-items:center;background:${background}">${logo(drawn)}</body>`,
  )
  await mkdir(dirname(root(path)), { recursive: true })
  await page.screenshot({ path: root(path), omitBackground: true })
}

await writeFile(root('apps/client/public/favicon.svg'), logo(64).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ') + '\n')
// for browsers that take no SVG icon
await png('apps/client/public/favicon.png', 32)
// iOS rounds the corners itself, so the purple fills them
await png('apps/client/public/apple-touch-icon.png', 180, 180, '#5b3cc4')
// macOS draws no shape of its own around this one: its icons are 824 wide on a canvas of 1024
await png('apps/desktop/assets/icon.png', 1024, 824)

await browser.close()
