// How a card looks, read off a card (../../typeset/tokens.ts): the host
// renders a fixed sample into a card built the way the board builds one
// (../canvas/cardContent.ts), on a stage that is laid out but never seen, and
// the typesetter's numbers — type, colours, insets, where a bullet sits — are
// read off what came out. So what the typesetter draws follows the
// stylesheets (styles/cards/content.css, and the Markdown packages' own)
// with no second copy of them to keep in step.
//
// Read again whenever the look may have changed: a stylesheet added,
// removed or edited in the document's head, or the page's own attributes
// (light and dark, the appearance settings).
// The tokens' hash is in every typeset picture's stamp
// (./typesetCards.ts), so pictures made in another look are made again.
//
// Popout safety: everything is the board's own document's and window's.

import type { BoardHost } from '../../platform/types.ts'
import { hashText } from '../../domain/hash.ts'
import type { BorderSide, CellBorders, TableAlign, TextStyle, TypesetTokens } from '../../typeset/tokens.ts'
import { createCardBody, createNodeElement, renderClippedMarkdown } from '../canvas/cardContent.ts'

import type { IdleSlices } from './idle.ts'

const STAGE_CLASS = 'topos-whiteboard-typeset-sample'

/** The callout types drawn apart; any other keyword is one of them (typeset/callouts.ts). */
const CALLOUT_TYPES = ['note', 'tip', 'important', 'warning', 'caution'] as const

const SAMPLE = [
  '# H',
  '## H',
  '### H',
  '#### H',
  '##### H',
  '###### H',
  '',
  'Body **bold** `code` [link](https://example.com) #tag ==mark==',
  '',
  '- bullet',
  '',
  '1. one',
  '',
  '- [ ] todo',
  '- [x] done',
  '',
  '> quote',
  '',
  ...CALLOUT_TYPES.flatMap((type) => [`> [!${type}] T`, '> c', '']),
  '```',
  'code',
  '```',
  '',
  '| h | h |',
  '| - | - |',
  '| c | c |',
  '| c | c |',
  '',
  '---',
].join('\n')

export type TypesetStyleDeps = Readonly<{
  host: BoardHost
  /** The board's root element: the sample is built inside it, under the
   * rules the board's own cards are. */
  root: HTMLElement
  slices: IdleSlices
  /** What links in the sample resolve against. */
  sourcePath: () => string
  /** The tokens changed (or were first known). */
  onChange: () => void
  reportError: (stage: string, error: unknown) => void
}>

export class TypesetStyle {
  private current: Readonly<{ tokens: TypesetTokens; hash: string }> | null = null
  private readonly observers: MutationObserver[] = []
  private refreshing = false
  private again = false
  private destroyed = false

  constructor(private readonly deps: TypesetStyleDeps) {
    const doc = deps.root.ownerDocument
    const win = doc.defaultView
    if (win) {
      const changed = () => this.refresh()
      // Only what touches a stylesheet: the head also holds the window's
      // title, which changes with every file opened.
      const head = new win.MutationObserver((records) => {
        if (records.some(touchesStyles)) this.refresh()
      })
      head.observe(doc.head, {
        childList: true,
        subtree: true,
        characterData: true,
      })
      const page = new win.MutationObserver(changed)
      page.observe(doc.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'style', 'data-scheme'],
      })
      this.observers.push(head, page)
    }
    this.refresh()
  }

  /** The tokens; null until first read. */
  get tokens(): TypesetTokens | null {
    return this.current?.tokens ?? null
  }

  /** Names the tokens, in every typeset picture's stamp; null until read. */
  get hash(): string | null {
    return this.current?.hash ?? null
  }

  destroy(): void {
    this.destroyed = true
    for (const observer of this.observers) observer.disconnect()
    this.observers.length = 0
  }

  private refresh(): void {
    if (this.destroyed) return
    if (this.refreshing) {
      this.again = true
      return
    }
    this.refreshing = true
    void (async () => {
      do {
        this.again = false
        if (!(await this.deps.slices.next())) return
        const tokens = await this.read()
        if (!tokens || this.destroyed) return
        const hash = hashText(JSON.stringify(tokens), this.deps.host.workers.version)
        if (hash === this.current?.hash) continue
        this.current = { tokens, hash }
        this.deps.onChange()
      } while (this.again && !this.destroyed)
    })()
      .catch((error: unknown) => this.deps.reportError('typeset style', error))
      .finally(() => {
        this.refreshing = false
      })
  }

  /** Builds the sample, reads it, takes it down. */
  private async read(): Promise<TypesetTokens | null> {
    const { host, root } = this.deps
    const doc = root.ownerDocument
    const stage = doc.createElement('div')
    stage.className = STAGE_CLASS
    const card = createNodeElement(doc, {
      id: 'typeset-sample',
      type: 'text',
      text: '',
      x: 0,
      y: 0,
      w: 400,
      h: 4000,
      extra: {},
    })
    const plain = createNodeElement(doc, {
      id: 'typeset-sample-plain',
      type: 'text',
      text: '',
      plain: true,
      x: 0,
      y: 0,
      w: 400,
      h: 200,
      extra: {},
    })
    const body = createCardBody(doc)
    const plainBody = createCardBody(doc)
    card.appendChild(body)
    plain.appendChild(plainBody)
    stage.append(card, plain)
    root.appendChild(stage)
    const sourcePath = this.deps.sourcePath()
    const renders = [renderClippedMarkdown(host, body, SAMPLE, sourcePath), renderClippedMarkdown(host, plainBody, 'Body', sourcePath)]
    try {
      await Promise.all(renders.map((r) => r.rendered))
      if (this.destroyed) return null
      return measureSample(card, plain)
    } finally {
      for (const r of renders) r.renderer.unload()
      stage.remove()
    }
  }
}

function touchesStyles(record: MutationRecord): boolean {
  const isStyle = (node: Node): boolean => node.nodeName === 'STYLE' || node.nodeName === 'LINK'
  if (record.type === 'characterData') {
    return record.target.parentNode?.nodeName === 'STYLE'
  }
  if (isStyle(record.target)) return true
  return Array.from(record.addedNodes).some(isStyle) || Array.from(record.removedNodes).some(isStyle)
}

/** Whether a computed colour paints nothing. */
const isClear = (color: string): boolean => color === 'transparent' || /,\s*0\)$/.test(color) || /\/\s*0\)$/.test(color)

const px = (value: string): number => {
  const n = Number.parseFloat(value)
  return Number.isFinite(n) ? n : 0
}

/** An icon's outlines (typeset/icons.ts): its paths, and its circles and
 * lines as paths. */
function outlinesOf(svg: Element | null): string[] {
  return Array.from(svg?.children ?? []).flatMap((shape) => {
    const n = (name: string) => Number(shape.getAttribute(name) ?? 0)
    if (shape.localName === 'path') return shape.getAttribute('d') ?? []
    if (shape.localName !== 'circle') return []
    const r = n('r')
    return `M${n('cx') - r} ${n('cy')}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
  })
}

/** An emoji's advance in `el`'s em, as the browser lays it out there. */
function emojiEm(el: Element | null, size: number): number {
  if (!el || size <= 0) return 1
  const probe = el.ownerDocument.createElement('span')
  probe.textContent = '✅✅'
  el.prepend(probe)
  const width = probe.getBoundingClientRect().width
  probe.remove()
  return width > 0 ? width / 2 / size : 1
}

/** Where `el`'s first line of text starts. */
function textStart(el: Element): DOMRect | null {
  const doc = el.ownerDocument
  const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue
    const range = doc.createRange()
    range.selectNodeContents(node)
    const rect = range.getClientRects()[0]
    if (rect) return rect
  }
  return null
}

export function measureSample(card: HTMLElement, plainCard: HTMLElement): TypesetTokens | null {
  const doc = card.ownerDocument
  const win = doc.defaultView
  const view = card.querySelector<HTMLElement>('.topos-whiteboard-card-view')
  if (!win || !view) return null
  const cs = (el: Element, pseudo?: string) => win.getComputedStyle(el, pseudo)
  const q = <T extends Element = HTMLElement>(selector: string): T | null => view.querySelector<T>(selector)
  /** A colour a custom property resolves to, as `color` computes it. */
  const resolve = (expr: string): string => {
    const probe = doc.createElement('span')
    probe.style.color = expr
    view.appendChild(probe)
    const color = cs(probe).color
    probe.remove()
    return color
  }
  /** An embedded image's frame, on an image put where an embed puts it:
   * the sample has no image of its own. */
  const imageFrame = (): TypesetTokens['image'] => {
    const p = doc.createElement('p')
    const img = doc.createElement('img')
    p.appendChild(img)
    ;(view.querySelector('.om-section') ?? view).appendChild(p)
    const style = cs(img)
    const frame = {
      border: {
        width: style.borderTopStyle === 'none' ? 0 : px(style.borderTopWidth),
        color: style.borderTopColor,
      },
      radius: px(style.borderTopLeftRadius),
    }
    p.remove()
    return frame
  }
  const textStyle = (el: Element | null, fallback?: TextStyle): TextStyle => {
    if (!el) {
      if (fallback) return fallback
      throw new Error('typeset sample: missing element')
    }
    const style = cs(el)
    const size = px(style.fontSize)
    const lineHeight = style.lineHeight === 'normal' ? size * 1.2 : px(style.lineHeight)
    return {
      family: style.fontFamily,
      size,
      weight: Number.parseInt(style.fontWeight, 10) || 400,
      italic: style.fontStyle === 'italic',
      color: style.color,
      lineHeight,
      baseline: baselineOf(el, style),
      ...(style.whiteSpace === 'break-spaces' ? { breakSpaces: true } : {}),
    }
  }
  /** Where `el`'s first line has its baseline, below its content's top: a
   * mark of no size put at its start sits on it. */
  const baselineOf = (el: Element, style: CSSStyleDeclaration): number => {
    const mark = doc.createElement('span')
    Object.assign(mark.style, {
      display: 'inline-block',
      width: '0',
      height: '0',
    })
    el.insertBefore(mark, el.firstChild)
    const top =
      el.getBoundingClientRect().top +
      // Half of a border two cells share is the other's.
      px(style.borderTopWidth) / (style.display === 'table-cell' && style.borderCollapse === 'collapse' ? 2 : 1) +
      px(style.paddingTop)
    const baseline = mark.getBoundingClientRect().top - top
    mark.remove()
    return baseline
  }

  /** From a card's edge to its content: border and padding, and the gutter
   * the preview keeps for a scrollbar (`scrollbar-gutter`), which the text
   * wraps short of — a width of the board's own, never the system's
   * (styles/cards/content.css). */
  const insetOf = (outer: HTMLElement, preview: HTMLElement) => {
    const outerBox = outer.getBoundingClientRect()
    const box = preview.getBoundingClientRect()
    const style = cs(preview)
    return {
      top: box.top + px(style.paddingTop) - outerBox.top,
      left: box.left + px(style.paddingLeft) - outerBox.left,
      right: outerBox.right - (box.left + preview.clientWidth - px(style.paddingRight)),
      bottom: outerBox.bottom - box.bottom,
    }
  }
  const inset = insetOf(card, view)
  const plainView = plainCard.querySelector<HTMLElement>('.topos-whiteboard-card-view')
  const plainInset = plainView ? insetOf(plainCard, plainView) : inset
  const contentLeft = view.getBoundingClientRect().left + px(cs(view).paddingLeft)
  // Where lines end: short of the scrollbar's gutter too (`insetOf`).
  const contentRight = card.getBoundingClientRect().right - inset.right

  const p = q('.om-section > p')
  const body = textStyle(p)
  const headings = [1, 2, 3, 4, 5, 6].map((n) => textStyle(q(`h${n}`), body)) as unknown as TypesetTokens['headings']

  const pill = (el: HTMLElement | null) => {
    const style = el ? cs(el) : null
    return {
      color: style?.color ?? body.color,
      background: style?.backgroundColor ?? 'transparent',
      scale: style ? px(style.fontSize) / body.size : 1,
      family: style && style.fontFamily !== body.family ? style.fontFamily : null,
      padX: style ? px(style.paddingLeft) : 0,
      radius: style ? px(style.borderTopLeftRadius) : 0,
    }
  }

  const list = q('.om-section > ul > li:not(.om-task)')
  const measure = doc.createElement('canvas').getContext('2d')
  if (measure) measure.font = `${body.weight} ${body.size}px ${body.family}`
  const link = q('a[href]')
  const linkStyle = link ? cs(link) : null

  const box = q<HTMLInputElement>('li.om-task input:not(:checked)')
  const checked = q<HTMLInputElement>('li.om-task input:checked')
  const boxRect = box?.getBoundingClientRect()
  const boxText = box?.nextElementSibling?.getBoundingClientRect()
  const taskTop = box?.closest('li')?.getBoundingClientRect().top ?? 0

  const quote = q('.om-section > blockquote')
  const quoteText = quote ? textStart(quote) : null

  const callout = q('.om-callout-note')
  const calloutTitle = callout?.querySelector('.om-callout-title') ?? null
  const calloutBody = callout?.querySelector('p:not(.om-callout-title)') ?? null
  const calloutTitleStart = calloutTitle ? textStart(calloutTitle) : null
  const types: Record<string, { color: string; background: string; icon: string[] }> = {}
  for (const type of CALLOUT_TYPES) {
    const el = q(`.om-callout-${type}`)
    const title = el?.querySelector('.om-callout-title')
    if (!el || !title) continue
    types[type] = {
      color: cs(title).color,
      background: cs(el).backgroundColor,
      icon: outlinesOf(title.querySelector('svg')),
    }
  }

  const pre = q('.om-section > pre.om-code')
  const code = pre?.querySelector('code') ?? null
  const codeStyle = code ? textStyle(code) : body
  const mark = q('mark')
  const table = q('.om-table-wrap table')
  const th = q('th')
  const td = q('td')
  const bodyRows = table ? Array.from(table.querySelectorAll('tbody > tr')) : []
  /** What a row's first cell is filled with: its own fill, or its row's,
   * or the table's. */
  const fillOf = (row: Element | null | undefined): string => {
    const cell = row?.firstElementChild
    for (const el of [cell, row, table]) {
      if (!el) continue
      const color = cs(el).backgroundColor
      if (!isClear(color)) return color
    }
    return 'transparent'
  }
  const sideOf = (style: CSSStyleDeclaration, side: 'Top' | 'Right' | 'Bottom' | 'Left'): BorderSide => ({
    width:
      style.getPropertyValue(`border-${side.toLowerCase()}-style`) === 'none'
        ? 0
        : px(style.getPropertyValue(`border-${side.toLowerCase()}-width`)),
    color: style.getPropertyValue(`border-${side.toLowerCase()}-color`),
  })
  const bordersOf = (el: Element | null | undefined): CellBorders => {
    const none = { width: 0, color: 'transparent' }
    if (!el) return [none, none, none, none]
    const style = cs(el)
    return [sideOf(style, 'Top'), sideOf(style, 'Right'), sideOf(style, 'Bottom'), sideOf(style, 'Left')]
  }
  const alignOf = (el: Element | null): TableAlign => {
    const align = el ? cs(el).textAlign : 'start'
    return align === 'center' ? 'center' : align === 'right' || align === 'end' ? 'right' : 'left'
  }
  const cellMinWidth = (el: Element | null): number => {
    if (!el) return 0
    const style = cs(el)
    const min = px(style.minWidth)
    if (style.boxSizing === 'border-box') return min
    return min + px(style.paddingLeft) + px(style.paddingRight) + px(style.borderLeftWidth) + px(style.borderRightWidth)
  }
  const hr = q('hr')

  return {
    inset,
    plainInset,
    body,
    headings,
    boldWeight: Number.parseInt(cs(q('strong') ?? view).fontWeight, 10) || 700,
    linkColor: cs(q('a[href]') ?? view).color,
    linkLine: {
      color: linkStyle?.textDecorationColor ?? body.color,
      offset: linkStyle ? px(linkStyle.textUnderlineOffset) : 0,
      width: 1,
    },
    highlight: {
      background: cs(q('mark') ?? view).backgroundColor,
      padX: mark ? px(cs(mark).paddingLeft) : 0,
      padY: mark ? px(cs(mark).paddingTop) : 0,
      radius: mark ? px(cs(mark).borderTopLeftRadius) : 2,
    },
    muted: resolve('var(--ome-muted-fg)'),
    code: pill(q('.om-section > p > code')),
    tag: pill(q('a.topos-tag')),
    list: {
      digit: measure?.measureText('0').width ?? body.size * 0.6,
      pixel: px(cs(view.querySelector('.topos-whiteboard-card-sizer') ?? view).getPropertyValue('--topos-whiteboard-pixel')) || 1,
      color: list ? cs(list, '::before').color : body.color,
    },
    task: {
      room: boxRect && boxText ? boxText.left - boxRect.left : 21,
      size: boxRect?.width ?? 12,
      radius: box ? px(cs(box).borderTopLeftRadius) : 3,
      border: box ? cs(box).borderTopColor : body.color,
      borderWidth: box ? px(cs(box).borderTopWidth) : 1,
      checked: checked ? cs(checked).backgroundColor : body.color,
      mark: resolve('var(--topos-on-ink)'),
      top: boxRect ? boxRect.top - taskTop : 6,
      doneColor: cs(q('li.om-task-done > .om-task-text') ?? view).color,
    },
    quote: {
      left: quote ? quote.getBoundingClientRect().left - contentLeft : 0,
      right: quote ? contentRight - quote.getBoundingClientRect().right : 0,
      barWidth: quote ? px(cs(quote).borderLeftWidth) : 0,
      barColor: quote ? cs(quote).borderLeftColor : body.color,
      indent: quote && quoteText ? quoteText.left - quote.getBoundingClientRect().left : 24,
      color: textStyle(quote?.querySelector('p') ?? quote, body).color,
    },
    callout: {
      radius: callout ? px(cs(callout).borderTopLeftRadius) : 8,
      padX: callout && calloutTitle ? calloutTitle.getBoundingClientRect().left - callout.getBoundingClientRect().left : 18,
      barWidth: callout ? px(cs(callout).borderLeftWidth) : 0,
      padY: callout && calloutTitle ? calloutTitle.getBoundingClientRect().top - callout.getBoundingClientRect().top : 12,
      padBottom: callout && calloutBody ? callout.getBoundingClientRect().bottom - calloutBody.getBoundingClientRect().bottom : 12,
      titleGap: calloutTitle ? px(cs(calloutTitle).paddingBottom) : 0,
      // The body's type but for its weight, so its baseline is the body's: a
      // mark cannot be put in the title's line, whose parts are boxes.
      title: { ...body, weight: Number.parseInt(cs(calloutTitle ?? view).fontWeight, 10) || 600 },
      titleIndent: calloutTitle && calloutTitleStart ? calloutTitleStart.left - calloutTitle.getBoundingClientRect().left : body.size * 1.5,
      icon: calloutTitle?.querySelector('svg')?.getBoundingClientRect().width ?? 14,
      types,
    },
    codeBlock: {
      family: codeStyle.family,
      size: codeStyle.size,
      lineHeight: codeStyle.lineHeight,
      baseline: codeStyle.baseline,
      color: codeStyle.color,
      background: pre ? cs(pre).backgroundColor : 'transparent',
      radius: pre ? px(cs(pre).borderTopLeftRadius) : 0,
      padX: pre && code ? code.getBoundingClientRect().left - pre.getBoundingClientRect().left : 16,
      padY: (pre ? px(cs(pre).paddingTop) : 0) + (code ? px(cs(code).paddingTop) : 0),
      wrap: code ? cs(code).whiteSpace.includes('wrap') : true,
    },
    table: {
      frame: table ? sideOf(cs(table), 'Top') : { width: 0, color: 'transparent' },
      collapse: table ? cs(table).borderCollapse === 'collapse' : true,
      spacing: table ? px(cs(table).borderSpacing) : 0,
      borders: {
        header: {
          first: bordersOf(th?.parentElement?.firstElementChild),
          last: bordersOf(th?.parentElement?.lastElementChild),
        },
        body: {
          first: bordersOf(bodyRows[0]?.firstElementChild),
          last: bordersOf(bodyRows[0]?.lastElementChild),
        },
      },
      padX: th ? px(cs(th).paddingLeft) : 8,
      padY: th ? px(cs(th).paddingTop) : 4,
      marginY: table?.parentElement ? px(cs(table.parentElement).paddingTop) : 0,
      header: textStyle(th, body),
      cell: textStyle(td, body),
      headerAlign: alignOf(th),
      align: alignOf(td),
      headerMinWidth: cellMinWidth(th),
      minWidth: cellMinWidth(td),
      headerBackground: fillOf(th?.parentElement),
      rowBackgrounds: [fillOf(bodyRows[0]), fillOf(bodyRows[1])],
    },
    rule: {
      color: resolve('var(--ome-border)'),
      thickness: hr ? px(cs(hr).backgroundSize.split(' ')[1]) : 1,
    },
    embed: pre ? cs(pre).backgroundColor : 'transparent',
    image: imageFrame(),
    emoji: emojiEm(p, body.size),
    math: displayMath(p),
  }
}

/** A display formula's container's margin and padding, in its em: read
 * off a container like the one MathJax puts one in, under whatever rules
 * style it — MathJax's own, once it has run, and the app's. */
function displayMath(p: Element | null): TypesetTokens['math'] {
  const win = p?.ownerDocument.defaultView
  if (!p || !win) return { margin: 0, padding: 0 }
  const probe = p.ownerDocument.createElement('mjx-container')
  probe.className = 'MathJax'
  probe.setAttribute('jax', 'CHTML')
  probe.setAttribute('display', 'true')
  p.appendChild(probe)
  const cs = win.getComputedStyle(probe)
  const em = Math.max(1, px(cs.fontSize))
  const math = {
    margin: px(cs.marginTop) / em,
    padding: px(cs.paddingTop) / em,
  }
  probe.remove()
  return math
}
