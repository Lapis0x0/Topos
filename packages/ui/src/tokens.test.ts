import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

type Color = [red: number, green: number, blue: number, alpha: number]

const sheet = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf8')
const [light, dark] = sheet
  .split(":root[data-scheme='dark']")
  .map((part) => new Map([...part.matchAll(/--topos-([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name!, value!] as const)))

function color(tokens: Map<string, string>, name: string): Color {
  const value = tokens.get(name) ?? light!.get(name)!
  const parts = value.startsWith('#') ? value.match(/\w\w/g)!.map((part) => parseInt(part, 16)) : value.match(/[\d.]+/g)!.map(Number)
  return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1]
}

const over = (top: Color, under: Color): Color => {
  const mix = (at: 0 | 1 | 2) => top[at] * top[3] + under[at] * (1 - top[3])
  return [mix(0), mix(1), mix(2), 1]
}

/** WCAG 2 contrast of two opaque colors. */
function contrast(a: Color, b: Color): number {
  const luminance = ([red, green, blue]: Color) => {
    const [r, g, b] = [red, green, blue].map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high! + 0.05) / (low! + 0.05)
}

describe.each([
  ['light', light!],
  ['dark', dark!],
])('the %s colors', (_, tokens) => {
  const surfaces = ['bg', 'bg-side', 'bg-float'].map((name) => color(tokens, name))
  const on = (layer: string) => surfaces.map((surface) => over(color(tokens, layer), surface))

  it.each(['text', 'text-soft', 'text-faint', 'icon'])('%s can be read on a page, beside it and over it', (name) => {
    for (const surface of surfaces) expect(contrast(color(tokens, name), surface)).toBeGreaterThanOrEqual(4.5)
    for (const surface of [...on('fill'), ...on('active')]) expect(contrast(color(tokens, name), surface)).toBeGreaterThanOrEqual(3)
  })

  it.each(['success', 'warning', 'danger-text'])('%s can be read as text', (name) => {
    expect(contrast(color(tokens, name), surfaces[0]!)).toBeGreaterThanOrEqual(4.5)
    for (const surface of [...surfaces, ...on('fill'), ...on('active')])
      expect(contrast(color(tokens, name), surface)).toBeGreaterThanOrEqual(3)
  })

  it('what floats in the dark is a step lighter than the page', () => {
    if (tokens === dark) expect(contrast(surfaces[2]!, surfaces[0]!)).toBeGreaterThanOrEqual(1.1)
  })

  it('a group of settings can be told from the page, and all in it be read', () => {
    const [page] = surfaces
    on('fill-soft').forEach((group, at) => expect(contrast(group, surfaces[at]!)).toBeGreaterThanOrEqual(1.03))
    for (const name of ['text', 'text-soft', 'text-faint'])
      expect(contrast(color(tokens, name), over(color(tokens, 'fill-soft'), page!))).toBeGreaterThanOrEqual(4.5)
  })

  it('what is set into a surface shows on a page, beside it and over it alike', () => {
    on('fill').forEach((inset, at) => expect(contrast(inset, surfaces[at]!)).toBeGreaterThanOrEqual(1.1))
  })
})
