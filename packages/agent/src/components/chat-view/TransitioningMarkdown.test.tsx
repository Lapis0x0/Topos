import { describe, it, expect, vi } from 'vitest'
vi.mock('./StreamingMarkdown.tsx', () => ({
  __esModule: true,
  default: ({ content }: { content: string }) => <span data-renderer="streaming">{content}</span>,
}))

vi.mock('./ObsidianMarkdown.tsx', () => ({
  __esModule: true,
  ObsidianMarkdown: ({ content }: { content: string }) => <span data-renderer="full">{content}</span>,
}))

import { renderToStaticMarkup } from 'react-dom/server'

import TransitioningMarkdown from './TransitioningMarkdown.tsx'

describe('TransitioningMarkdown', () => {
  it('stays on the player while the display state is streaming', () => {
    const html = renderToStaticMarkup(<TransitioningMarkdown content="逐次更新进来的正文" generationState="streaming" />)

    expect(html).toContain('data-renderer="streaming"')
    expect(html).toContain('逐次更新进来的正文')
  })

  // 展示态已收尾，`content` 就是终态文本，交给全量渲染器。
  it('hands a settled message to the full renderer', () => {
    const html = renderToStaticMarkup(<TransitioningMarkdown content="终态文本" generationState="completed" />)

    expect(html).toContain('data-renderer="full"')
    expect(html).toContain('终态文本')
  })
})
