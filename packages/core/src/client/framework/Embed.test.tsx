// @vitest-environment happy-dom
import { act, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { Config } from '../config.ts'
import { I18n } from '../i18n.ts'
import { PluginManager } from '../plugins.ts'
import { useCtx } from '../ui/hooks.ts'
import { FrameworkContext } from '../ui/hooks.ts'
import { coreMessages } from '../messages.ts'
import { Vault } from '../vault.ts'
import { MemoryFileSystem } from '../../testing/memory-fs.ts'
import { Addresses } from './addresses.ts'
import { Decorations } from './decorations.ts'
import { Embed, EmbedChain, MAX_EMBED_DEPTH, useEmbedChain } from './Embed.tsx'
import { fileAddresses } from './files.ts'
import { formatSize, PlaceholderPage } from './Placeholder.tsx'
import { Views, type CardViewProps } from './views.ts'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

const vault = {
  '间隔重复.md': '# 间隔重复',
  '主动回忆.md': '# 主动回忆',
  '附件/访谈录音.m4a': 'x'.repeat(4400),
}

async function setup() {
  const root = new Context()
  await root.use(MemoryFileSystem, vault)
  await root.use(I18n, { locale: 'zh' })
  root.i18n.define(coreMessages)
  await root.use(Vault)
  await root.use(Addresses)
  await root.use(Config)
  await root.use(Decorations)
  await root.use(Views)
  await root.use(PluginManager, { catalog: [] })
  await root.use(fileAddresses)
  root.addresses.registerFileType({ id: 'md', extensions: ['md'], icon: 'note', hideExtension: true })
  return root
}

function render(ctx: Context, element: ReactElement): HTMLElement {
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

/** A card view that shows the embed chain it is in and embeds whatever `links` says its note embeds. */
function linkingCard(links: Record<string, string>) {
  return function LinkingCard({ address }: CardViewProps) {
    const chain = useEmbedChain()
    return (
      <div className="test-card" data-chain={chain.join(' > ')}>
        {links[address] && <Embed address={links[address]} scale="card" />}
      </div>
    )
  }
}

describe('Embed', () => {
  it('frames the card view in a card titled from the descriptor, inside the embed chain', async () => {
    const ctx = await setup()
    ctx.views.register({ id: 'md.card', title: () => 'md', patterns: [{ file: ['md'] }], scale: 'card', component: linkingCard({}) })
    const el = render(
      ctx,
      <EmbedChain chain={['间隔重复.md']}>
        <Embed address="主动回忆.md" scale="card" />
      </EmbedChain>,
    )
    const card = el.querySelector('.topos-embed-card') as HTMLElement
    expect(card.dataset).toMatchObject({ address: '主动回忆.md', view: 'md.card' })
    expect(card.querySelector('.topos-card-title')?.textContent).toBe('主动回忆')
    expect((card.querySelector('.test-card') as HTMLElement).dataset.chain).toBe('间隔重复.md > 主动回忆.md')
  })

  it('shows an address already in the chain as a reference, saying why', async () => {
    const ctx = await setup()
    ctx.views.register({
      id: 'md.card',
      title: () => 'md',
      patterns: [{ file: ['md'] }],
      scale: 'card',
      component: linkingCard({ '主动回忆.md': '间隔重复.md' }),
    })
    const el = render(
      ctx,
      <EmbedChain chain={['间隔重复.md']}>
        <Embed address="主动回忆.md" scale="card" />
      </EmbedChain>,
    )
    expect(el.querySelectorAll('.topos-embed-card')).toHaveLength(1)
    const cycle = el.querySelector('.topos-embed-cycle') as HTMLElement
    expect(cycle.dataset.address).toBe('间隔重复.md')
    expect(cycle.querySelector('.topos-ref-title')?.textContent).toBe('间隔重复')
    expect(cycle.textContent).toContain('循环嵌入：「间隔重复」已在上层出现')
  })

  it('stops nesting cards at the depth limit even without a cycle', async () => {
    const ctx = await setup()
    const el = render(
      ctx,
      <EmbedChain chain={Array.from({ length: MAX_EMBED_DEPTH }, (_, i) => `n${i}.md`)}>
        <Embed address="主动回忆.md" scale="card" />
      </EmbedChain>,
    )
    expect(el.querySelector('.topos-embed-card')).toBeNull()
    expect(el.querySelector('.topos-ref-title')?.textContent).toBe('主动回忆')
  })

  it('draws a card from the descriptor when no card view claims the address', async () => {
    const ctx = await setup()
    const el = render(ctx, <Embed address="附件/访谈录音.m4a" scale="card" />)
    const card = el.querySelector('.topos-embed-card') as HTMLElement
    expect(card.dataset.view).toBeUndefined()
    expect(card.querySelector('.topos-card-title')?.textContent).toBe('访谈录音.m4a')
  })

  it('draws references and rows itself', async () => {
    const ctx = await setup()
    const el = render(
      ctx,
      <>
        <Embed address="主动回忆.md" scale="reference" label="回忆" />
        <Embed address="./主动回忆.md" scale="row" />
      </>,
    )
    expect(el.querySelector('.topos-ref-title')?.textContent).toBe('回忆')
    expect((el.querySelector('.topos-row') as HTMLElement).dataset.address).toBe('主动回忆.md')
  })
})

describe('card chrome and editing', () => {
  it('draws a card without the framework’s frame for a host that draws its own, and tells the view whether it may edit', async () => {
    const ctx = await setup()
    const seen: boolean[] = []
    ctx.views.register({
      id: 'probe',
      title: () => 'probe',
      patterns: [{ file: ['m4a'] }],
      scale: 'card',
      component: ({ editable }: CardViewProps) => {
        seen.push(editable)
        return <div className="probe" />
      },
    })
    const framed = render(ctx, <Embed address="附件/访谈录音.m4a" scale="card" />)
    expect(framed.querySelector('.topos-card')).not.toBeNull()
    const bare = render(ctx, <Embed address="附件/访谈录音.m4a" scale="card" chrome="none" editable />)
    expect(bare.querySelector('.topos-card')).toBeNull()
    expect(bare.querySelector('[data-chrome="none"] .probe')).not.toBeNull()
    expect([...new Set(seen)]).toEqual([false, true])
  })
})

describe('contexts', () => {
  it('gives a view its own plugin’s context through useCtx, while framework components read the shell’s', async () => {
    const ctx = await setup()
    let seen: { fromHook: unknown; fromProps: unknown } | undefined
    function Probe(props: CardViewProps) {
      seen = { fromHook: useCtx(), fromProps: props.ctx }
      return <Embed address="主动回忆.md" scale="reference" />
    }
    const plugin = (pluginCtx: Context) => {
      pluginCtx.views.register({ id: 'probe', title: () => 'probe', patterns: [{ file: ['m4a'] }], scale: 'card', component: Probe })
    }
    plugin.inject = ['views']
    await ctx.use(plugin)
    const el = render(ctx, <Embed address="附件/访谈录音.m4a" scale="card" />)
    expect(seen!.fromHook).toBe(seen!.fromProps)
    expect(seen!.fromHook).not.toBe(ctx)
    // the reference inside the plugin's view still found the core services
    expect(el.querySelector('.topos-ref-title')?.textContent).toBe('主动回忆')
  })

  it('mounts an embed for DOM code inside the shell that holds the element, and nothing for a detached one', async () => {
    const ctx = await setup()
    const container = document.createElement('div')
    document.body.append(container)
    const detach = ctx.views.attachShell(container, ctx)
    const inside = document.createElement('div')
    container.append(inside)
    let cleanup!: () => void
    act(() => {
      cleanup = ctx.views.embed(inside, { address: '主动回忆.md', scale: 'reference', chain: [] })
    })
    expect(inside.querySelector('.topos-ref-title')?.textContent).toBe('主动回忆')
    cleanup()
    expect(ctx.views.embed(document.createElement('div'), { address: 'a.md', scale: 'reference', chain: [] })).toBeTypeOf('function')
    const outside = document.createElement('div')
    document.body.append(outside)
    expect(() => ctx.views.embed(outside, { address: 'a.md', scale: 'reference', chain: [] })).toThrow(/client shell/)
    detach()
    container.remove()
    outside.remove()
  })
})

describe('placeholder page', () => {
  it('describes a file no view can open the way the file tree does', async () => {
    const ctx = await setup()
    const el = render(ctx, <PlaceholderPage address="附件/访谈录音.m4a" />)
    expect(el.querySelector('.topos-placeholder-title')?.textContent).toBe('访谈录音.m4a')
    expect(el.querySelector('.topos-placeholder-meta')?.textContent).toMatch(/^4 KB · .+修改$/)
    expect(el.querySelector('.topos-placeholder-message')?.textContent).toBe('没有插件能打开这类文件')
  })

  it('says when the file is gone or the address belongs to no plugin', async () => {
    const ctx = await setup()
    expect(render(ctx, <PlaceholderPage address="没有.m4a" />).querySelector('.topos-placeholder-message')?.textContent).toBe(
      '这个文件已经不存在了',
    )
    expect(render(ctx, <PlaceholderPage address="topos:graph" />).querySelector('.topos-placeholder-message')?.textContent).toBe(
      '没有插件能打开这个地址',
    )
  })

  it('formats sizes', () => {
    expect(formatSize(820)).toBe('820 B')
    expect(formatSize(820 * 1024)).toBe('820 KB')
    expect(formatSize(4.2 * 1024 * 1024)).toBe('4.2 MB')
  })
})
