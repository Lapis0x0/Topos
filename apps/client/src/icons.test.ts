import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Logo } from '@topos/ui'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

it('the page icon is the logo the interface draws (else run `pnpm icons`)', () => {
  const drawn = renderToStaticMarkup(createElement(Logo, { size: 64 }))
  expect(read('../public/favicon.svg').trim().replace(' xmlns="http://www.w3.org/2000/svg"', '')).toBe(drawn)
})

it('every page names the icon', () => {
  for (const page of ['index', 'launcher', 'gallery']) expect(read(`../${page}.html`)).toContain('href="/favicon.svg"')
})
