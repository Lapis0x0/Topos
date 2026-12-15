import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LAYER_ORDER } from './index.ts'

const here = fileURLToPath(new URL('.', import.meta.url))
const packagesDir = join(here, '../..')

const read = (path: string) => readFileSync(path, 'utf8')

/** Every stylesheet under packages/<name>/src. */
function stylesheets(): string[] {
  const found: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.name.endsWith('.css')) found.push(path)
    }
  }
  for (const pkg of readdirSync(packagesDir, { withFileTypes: true })) {
    if (pkg.isDirectory()) walk(join(packagesDir, pkg.name, 'src'))
  }
  return found
}

const declared = (css: string) => new Set([...css.matchAll(/(--topos-[\w-]+)\s*:/g)].map((m) => m[1]))
const used = (css: string) => new Set([...css.matchAll(/var\(\s*(--topos-[\w-]+)/g)].map((m) => m[1]))

describe('design tokens', () => {
  const tokensCss = read(join(here, 'tokens.css'))
  const tokens = declared(tokensCss)

  it('defines every token a stylesheet uses', () => {
    const missing: string[] = []
    for (const file of stylesheets()) {
      const css = read(file)
      const local = declared(css)
      for (const name of used(css)) {
        if (!tokens.has(name) && !local.has(name)) missing.push(`${file.slice(packagesDir.length + 1)}: ${name}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('overrides in the dark scheme only tokens the light scheme defines', () => {
    const dark = tokensCss.slice(tokensCss.indexOf('prefers-color-scheme: dark'))
    const light = declared(tokensCss.slice(0, tokensCss.indexOf('prefers-color-scheme: dark')))
    expect([...declared(dark)].filter((name) => !light.has(name))).toEqual([])
  })
})

describe('cascade layers', () => {
  it('styles.css declares the layers in LAYER_ORDER, before anything else', () => {
    const css = read(join(here, 'styles.css')).replace(/\/\*[\s\S]*?\*\//g, '')
    const first = css.trim().split(';')[0]
    expect(first).toBe(`@layer ${LAYER_ORDER.join(', ')}`)
  })
})
