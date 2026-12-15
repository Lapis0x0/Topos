// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { I18n } from '../i18n.ts'
import { FrameworkContext } from '../ui/hooks.ts'
import { coreMessages } from '../messages.ts'
import { Vault } from '../vault.ts'
import { MemoryFileSystem } from '../../testing/memory-fs.ts'
import { Addresses } from './addresses.ts'
import { Decorations } from './decorations.ts'
import { fileAddresses } from './files.ts'
import { AddressRef, AddressRow } from './AddressViews.tsx'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

async function setup() {
  const root = new Context()
  await root.use(MemoryFileSystem, { '学习/认知科学/间隔重复.md': '# 间隔重复', '学习/封面.png': 'png' })
  await root.use(I18n, { locale: 'zh' })
  root.i18n.define(coreMessages)
  await root.use(Vault)
  await root.use(Addresses)
  await root.use(Decorations)
  await root.use(fileAddresses)
  root.addresses.registerFileType({ id: 'md', extensions: ['md'], icon: 'note', hideExtension: true, iconInReferences: false })
  return root
}

function render(ctx: Context, element: React.ReactElement): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  act(() => root.render(<FrameworkContext.Provider value={ctx}>{element}</FrameworkContext.Provider>))
  cleanups.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return host
}

describe('AddressRow', () => {
  it('draws a note from its descriptor, with its folder at the end', async () => {
    const ctx = await setup()
    const el = render(ctx, <AddressRow address="学习/认知科学/间隔重复.md" trailing="location" />)
    const row = el.querySelector('.topos-row') as HTMLElement
    expect(row.dataset.address).toBe('学习/认知科学/间隔重复.md')
    expect(row.querySelector('.topos-row-title')?.textContent).toBe('间隔重复')
    expect(row.querySelector('.topos-row-trailing')?.textContent).toBe('认知科学')
  })

  it('marks an address with nothing behind it as not created', async () => {
    const ctx = await setup()
    const el = render(ctx, <AddressRow address="元认知.md" />)
    const row = el.querySelector('.topos-row') as HTMLElement
    expect(row.hasAttribute('data-unresolved')).toBe(true)
    expect(row.querySelector('.topos-row-title')?.textContent).toBe('元认知.md')
    expect(row.querySelector('.topos-row-trailing')?.textContent).toBe('未创建')
  })

  it('shows the marks other plugins put on the address', async () => {
    const ctx = await setup()
    ctx.decorations.register({ id: 'sync', decorate: (_, emit) => (emit([{ label: '同步冲突', tone: 'danger' }]), () => {}) })
    const el = render(ctx, <AddressRow address="学习/认知科学/间隔重复.md" />)
    const badge = el.querySelector('.topos-badge') as HTMLElement
    expect(badge.textContent).toBe('同步冲突')
    expect(badge.dataset.tone).toBe('danger')
  })
})

describe('AddressRef', () => {
  it('leaves the icon off notes and puts it on other kinds of file', async () => {
    const ctx = await setup()
    const note = render(ctx, <AddressRef address="学习/认知科学/间隔重复.md" />)
    expect(note.querySelector('.topos-ref-title')?.textContent).toBe('间隔重复')
    expect(note.querySelector('svg')).toBeNull()
    const image = render(ctx, <AddressRef address="学习/封面.png" />)
    expect(image.querySelector('svg')).not.toBeNull()
  })

  it('shows a link’s alias, and dashes a reference to nothing', async () => {
    const ctx = await setup()
    const el = render(ctx, <AddressRef address="元认知.md" label="元认知" />)
    const ref = el.querySelector('.topos-ref') as HTMLElement
    expect(ref.querySelector('.topos-ref-title')?.textContent).toBe('元认知')
    expect(ref.hasAttribute('data-unresolved')).toBe(true)
  })
})
