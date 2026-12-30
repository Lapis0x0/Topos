import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LAYER_ORDER } from './index.ts'

const here = fileURLToPath(new URL('.', import.meta.url))
const packagesDir = join(here, '../..')

const read = (path: string) => readFileSync(path, 'utf8')

/** The stylesheets under packages/<name>/src, by package. */
function stylesheets(): string[][] {
  const packages: string[][] = []
  let found: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.name.endsWith('.css')) found.push(path)
    }
  }
  for (const pkg of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!pkg.isDirectory()) continue
    packages.push((found = []))
    walk(join(packagesDir, pkg.name, 'src'))
  }
  return packages
}

const declared = (css: string) => new Set([...css.matchAll(/(--topos-[\w-]+)\s*:/g)].map((m) => m[1]))
/** A variable used with a fallback need not be set in a stylesheet: code sets it. */
const used = (css: string) => new Set([...css.matchAll(/var\(\s*(--topos-[\w-]+)\s*\)/g)].map((m) => m[1]))

describe('design tokens', () => {
  const tokensCss = read(join(here, 'tokens.css'))
  const tokens = declared(tokensCss)

  it('defines every token a stylesheet uses', () => {
    const missing: string[] = []
    for (const files of stylesheets()) {
      // a package's own variables are set in one of its stylesheets and used in the others
      const local = new Set(files.flatMap((file) => [...declared(read(file))]))
      for (const file of files) {
        for (const name of used(read(file))) {
          if (!tokens.has(name) && !local.has(name)) missing.push(`${file.slice(packagesDir.length + 1)}: ${name}`)
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('overrides in the dark scheme only tokens the light scheme defines', () => {
    const dark = tokensCss.slice(tokensCss.indexOf(":root[data-scheme='dark']"))
    const light = declared(tokensCss.slice(0, tokensCss.indexOf(":root[data-scheme='dark']")))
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
