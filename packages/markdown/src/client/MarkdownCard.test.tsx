// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { CordisContext, FrameworkContext, I18n, parseAddress, Vault } from '@topos/core/client'
import { MemoryFileSystem } from '@topos/core/testing'
import { MarkdownService } from './service.ts'
import { MarkdownFiles } from './files.ts'
import { MarkdownCard } from './MarkdownCard.tsx'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('Markdown card', () => {
  it('is an editor on the shared file when the host lets the person edit it', async () => {
    const root = new Context()
    await root.use(MemoryFileSystem, { 'a.md': 'hello' })
    await root.use(I18n, { locale: 'en' })
    await root.use(Vault)
    await root.use(MarkdownService)
    await root.use(MarkdownFiles, { saveDelay: 0 })
    const host = document.createElement('div')
    document.body.append(host)
    const react = createRoot(host)
    act(() =>
      react.render(
        <FrameworkContext.Provider value={root}>
          <CordisContext.Provider value={root}>
            <MarkdownCard ctx={root} address="a.md" target={parseAddress('a.md')} path="a.md" editable />
          </CordisContext.Provider>
        </FrameworkContext.Provider>,
      ),
    )
    await vi.waitFor(() => expect(host.querySelector('.cm-content')?.textContent).toContain('hello'))
    expect(root.markdownFiles.open()).toEqual(['a.md'])
    act(() => react.unmount())
    await vi.waitFor(() => expect(root.markdownFiles.open()).toEqual([]))
    host.remove()
  })
})
