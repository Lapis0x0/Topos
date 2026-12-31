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
import { Actions } from './actions.ts'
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
  await root.use(MemoryFileSystem, { '学习/认知科学/间隔重复.md': '# 间隔重复', '学习/封面.png': 'png', '学习/第1.2节/a.md': '' })
  await root.use(I18n, { locale: 'zh' })
  root.i18n.define(coreMessages)
  await root.use(Vault)
  await root.use(Addresses)
  await root.use(Decorations)
  await root.use(Actions)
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

  it('says the type by the extension at the end instead of an icon, for files other than notes', async () => {
    const ctx = await setup()
    const show = (address: string) => {
      const el = render(ctx, <AddressRow address={address} type="extension" />)
      expect(el.querySelector('.topos-row-leading')).toBeNull()
      return [el.querySelector('.topos-row-title')?.textContent, el.querySelector('.topos-row-extension')?.textContent]
    }
    expect(show('学习/封面.png')).toEqual(['封面', 'png'])
    expect(show('学习/认知科学/间隔重复.md')).toEqual(['间隔重复', undefined])
    expect(show('学习/第1.2节/')).toEqual(['第1.2节', undefined])
  })

  it('shows the marks other plugins put on the address', async () => {
    const ctx = await setup()
    ctx.decorations.register({ id: 'sync', decorate: (_, emit) => (emit([{ label: '同步冲突', tone: 'danger' }]), () => {}) })
    const el = render(ctx, <AddressRow address="学习/认知科学/间隔重复.md" />)
    const badge = el.querySelector('.topos-badge') as HTMLElement
    expect(badge.textContent).toBe('同步冲突')
    expect(badge.dataset.tone).toBe('danger')
  })

  it('draws marks as dots and letters, and runs a mark’s action on the address when it is clicked', async () => {
    const ctx = await setup()
    const ran: string[][] = []
    ctx.actions.register({
      id: 'git.diff',
      title: () => 'diff',
      group: 'open',
      patterns: [{ file: '*' }],
      run: ({ targets }) => void ran.push([...targets]),
    })
    ctx.decorations.register({
      id: 'git',
      decorate: (_, emit) => (
        emit([
          { kind: 'letter', letter: 'M', label: '已修改', color: 'orange', action: 'git.diff' },
          { kind: 'dot', label: '未读', color: 'blue' },
        ]),
        () => {}
      ),
    })
    let rowClicks = 0
    const el = render(ctx, <AddressRow address="学习/认知科学/间隔重复.md" onClick={() => rowClicks++} />)
    const letter = el.querySelector('.topos-mark-letter') as HTMLElement
    expect(letter.textContent).toBe('M')
    expect(letter.dataset.color).toBe('orange')
    expect(el.querySelector('.topos-mark-dot')?.getAttribute('aria-label')).toBe('未读')
    act(() => (letter.closest('button') as HTMLElement).click())
    await Promise.resolve()
    expect(ran).toEqual([['学习/认知科学/间隔重复.md']])
    expect(rowClicks).toBe(0)
  })

  it('draws a checkbox for a descriptor that has one, and toggling runs its action', async () => {
    const ctx = await setup()
    const toggled: string[] = []
    ctx.actions.register({
      id: 'task.toggle',
      title: () => 'toggle',
      group: 'edit',
      patterns: [{ topos: 'task' }],
      run: ({ targets }) => void toggled.push(...targets),
    })
    ctx.addresses.register({
      id: 'task',
      scheme: { type: 'task' },
      describe: (_, emit) => (emit({ icon: 'check', title: '复习', check: { checked: true, toggle: 'task.toggle' } }), () => {}),
    })
    const el = render(ctx, <AddressRow address="topos:task/1" />)
    const box = el.querySelector('.topos-row-checkbox') as HTMLInputElement
    expect(box.checked).toBe(true)
    act(() => box.click())
    await Promise.resolve()
    expect(toggled).toEqual(['topos:task/1'])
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
