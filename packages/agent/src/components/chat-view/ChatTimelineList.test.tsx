import { describe, it, expect, vi } from 'vitest'
vi.mock('react', async () => {
  const actual = await vi.importActual<typeof ReactModule>('react')
  return {
    ...actual,
    useLayoutEffect: actual.useEffect,
  }
})

import type * as ReactModule from 'react'
import type { RefObject } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { ChatTimelineItem } from '../../types/chat-timeline.ts'

import { ChatTimelineList, getVisibleUserMessageIds } from './ChatTimelineList.tsx'

function makeUserItem(id: string): ChatTimelineItem {
  return {
    kind: 'user-message',
    id,
    renderKey: id,
    messageId: id,
    revision: 1,
  }
}

function renderList(props: {
  items: ChatTimelineItem[]
  bottomSpacerHeight?: number
  hasEarlierMessages?: boolean
  hasNewerMessages?: boolean
}) {
  const ref = { current: null } as unknown as RefObject<HTMLElement>
  return renderToStaticMarkup(
    <ChatTimelineList
      items={props.items}
      scrollContainerRef={ref}
      bottomSpacerHeight={props.bottomSpacerHeight}
      hasEarlierMessages={props.hasEarlierMessages}
      hasNewerMessages={props.hasNewerMessages}
      onLoadEarlier={props.hasEarlierMessages ? vi.fn() : undefined}
      onLoadNewer={props.hasNewerMessages ? vi.fn() : undefined}
      renderItem={(item) => (
        <div data-testid="row" data-key={item.renderKey}>
          {item.renderKey}
        </div>
      )}
    />,
  )
}

describe('ChatTimelineList windowed timeline', () => {
  it('renders all items in the current window', () => {
    const html = renderList({
      items: Array.from({ length: 12 }, (_, i) => makeUserItem(`m-${i}`)),
    })

    expect(html).toContain('data-key="m-0"')
    expect(html).toContain('data-key="m-11"')
    expect(html).not.toContain('mock-virtuoso')
    expect(html).toContain('topos-agent-chat-timeline-content')
  })

  it('renders a spacer div at the tail', () => {
    const html = renderList({
      items: [makeUserItem('a'), makeUserItem('b')],
      bottomSpacerHeight: 120,
    })

    expect(html).toContain('topos-agent-chat-timeline-bottom-spacer')
    expect(html).toContain('height:120px')
    const spacerIndex = html.indexOf('topos-agent-chat-timeline-bottom-spacer')
    const liveEdgeIndex = html.indexOf('topos-agent-chat-live-edge-sentinel')
    const lastRowIndex = html.lastIndexOf('data-key="b"')
    expect(spacerIndex).toBeGreaterThan(lastRowIndex)
    expect(liveEdgeIndex).toBeGreaterThan(spacerIndex)
  })

  it('always renders a live-edge sentinel at the true timeline end', () => {
    const html = renderList({ items: [makeUserItem('a')] })

    expect(html).toContain('topos-agent-chat-live-edge-sentinel')
    expect(html.indexOf('topos-agent-chat-live-edge-sentinel')).toBeGreaterThan(html.lastIndexOf('data-key="a"'))
  })

  it('omits the spacer when height is 0', () => {
    const html = renderList({
      items: [makeUserItem('a')],
      bottomSpacerHeight: 0,
    })

    expect(html).not.toContain('topos-agent-chat-timeline-bottom-spacer')
  })

  it('renders nothing for unloaded history in either direction', () => {
    const html = renderList({
      items: [makeUserItem('a')],
      hasEarlierMessages: true,
      hasNewerMessages: true,
    })

    expect(html).not.toContain('topos-agent-chat-history-window-sentinel')
    expect(html).not.toContain('Load earlier messages')
    expect(html).not.toContain('Load newer messages')
    expect(html).not.toContain('role="status"')
  })

  it('uses messageId for user scroll anchors', () => {
    const html = renderList({
      items: [makeUserItem('user-anchor')],
    })

    expect(html).toContain('data-topos-agent-user-anchor-id="user-anchor"')
  })
})

describe('getVisibleUserMessageIds', () => {
  const anchors = [
    { messageId: 'first', top: -300 },
    { messageId: 'second', top: 240 },
    { messageId: 'third', top: 680 },
  ]

  it('keeps a turn visible while its assistant response intersects the viewport', () => {
    expect(
      getVisibleUserMessageIds({
        anchors,
        contentBottom: 900,
        viewportTop: 0,
        viewportBottom: 200,
      }),
    ).toEqual(['first'])
  })

  it('returns every turn crossed by the viewport', () => {
    expect(
      getVisibleUserMessageIds({
        anchors,
        contentBottom: 900,
        viewportTop: 200,
        viewportBottom: 300,
      }),
    ).toEqual(['first', 'second'])
  })

  it('does not extend the last turn beyond the rendered conversation content', () => {
    expect(
      getVisibleUserMessageIds({
        anchors,
        contentBottom: 900,
        viewportTop: 910,
        viewportBottom: 1000,
      }),
    ).toEqual([])
  })
})
