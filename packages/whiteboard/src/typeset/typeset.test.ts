import { describe, expect, test } from 'vitest'
import { breakLines, breakOpportunities, contentWidths } from './breaking.ts'
import { layoutCard, layoutCardWith } from './layout.ts'
import { type MathLayout, mathKey } from './math.ts'
import { BOLD, CODE, HIGHLIGHT, ITALIC, type Inline, LINK, STRIKE, TAG } from './model.ts'
import { linkText, parseCard } from './parse.ts'
import type { TextStyle, TypesetTokens } from './tokens.ts'

// Latin 8 units a character, CJK 16: enough to reason about where lines
// break without a font.
const measure = (text: string): number => Array.from(text).reduce((sum, ch) => sum + ((ch.codePointAt(0) ?? 0) > 0x2e80 ? 16 : 8), 0)
const plain = () => ({ font: 'f', padX: 0 })
const texts = (lines: ReturnType<typeof breakLines>) => lines.map((line) => line.pieces.map((p) => p.text).join(''))

describe('parseCard', () => {
  test("knows the source line each of the document's blocks starts on", () => {
    const lines = (markdown: string) => parseCard(markdown).map((section) => section.line)
    // Frontmatter taken off, a formula over lines left as one.
    const markdown = [
      '---', // 0
      'a: 1',
      '---',
      '> [!note] Title', // 3
      '> body',
      '',
      '$$', // 6
      'x^2',
      '$$',
      '',
      '- one', // 10
      '   ',
      '- two',
      '',
      'last', // 14
    ].join('\n')
    expect(lines(markdown)).toEqual([3, 6, 10, 14])
    // A block inside another has no line of its own.
    const [quote] = parseCard('> a\n>\n> b')
    expect(quote.block.kind === 'quote' && quote.block.children[0].line).toBe(undefined)
  })

  test('drops front matter and spaces blocks by the blank lines after them', () => {
    const sections = parseCard('---\na: 1\n---\n# Title\nbody\n\n\nnext')
    expect(sections.map((s) => s.block.kind)).toEqual(['heading', 'paragraph', 'paragraph'])
    expect(sections.map((s) => s.blankAfter).slice(0, 2)).toEqual([0, 2])
  })

  test('reads Obsidian syntax CommonMark leaves as text', () => {
    const [section] = parseCard('a **b** *c* ~~d~~ `e` [[note|alias]] [x](http://x) #tag #123 ==f **g** h== z')
    const block = section.block
    if (block.kind !== 'paragraph') throw new Error(block.kind)
    const find = (text: string): Inline | undefined => block.inlines.find((i) => i.text.includes(text))
    expect(find('b')?.flags).toBe(BOLD)
    expect(find('c')?.flags).toBe(ITALIC)
    expect(find('d')?.flags).toBe(STRIKE)
    expect(find('e')?.flags).toBe(CODE)
    expect(find('alias')?.flags).toBe(LINK)
    expect(find('x')?.flags).toBe(LINK)
    expect(find('#tag')?.flags).toBe(TAG)
    expect(find('#123')?.flags ?? 0).toBe(0)
    expect(find('f ')?.flags).toBe(HIGHLIGHT)
    expect(block.inlines.find((i) => i.text === 'g')?.flags).toBe(HIGHLIGHT | BOLD)
    expect(find(' z')?.flags).toBe(0)
  })

  test('a soft line break is a line break', () => {
    const [section] = parseCard('one\ntwo')
    if (section.block.kind !== 'paragraph') throw new Error('paragraph')
    expect(section.block.inlines.map((i) => i.text)).toEqual(['one', '\n', 'two'])
  })

  test('callouts, quotes, tasks, numbered lists and lone embeds', () => {
    const sections = parseCard('> [!Tip] Title here\n> body\n\n> quoted\n\n- [ ] todo\n- [x] done\n\n3. three\n\n![[note]]')
    const [callout, quote, tasks, numbered, embed] = sections.map((s) => s.block)
    expect(callout).toMatchObject({ kind: 'callout', type: 'tip' })
    if (callout.kind === 'callout') {
      expect(callout.title.map((i) => i.text).join('')).toBe('Title here')
      expect(callout.children[0].block.kind).toBe('paragraph')
    }
    expect(quote.kind).toBe('quote')
    if (tasks.kind !== 'list') throw new Error(tasks.kind)
    expect(tasks.items.map((i) => i.checked)).toEqual([false, true])
    expect(numbered).toMatchObject({ kind: 'list', ordered: true, start: 3 })
    expect(embed).toEqual({ kind: 'embed', target: 'note' })
  })

  test('a callout body starts under its title, a list included', () => {
    const [section] = parseCard('> [!question] Q\n> 1. one\n> 2. two')
    const callout = section.block
    if (callout.kind !== 'callout') throw new Error(callout.kind)
    expect(callout.title.map((i) => i.text).join('')).toBe('Q')
    expect(callout.children[0].block).toMatchObject({
      kind: 'list',
      ordered: true,
      start: 1,
    })
  })

  test('a folded callout shows only its title', () => {
    const [section] = parseCard('> [!info]- Files\n> - one\n> - two')
    if (section.block.kind !== 'callout') throw new Error(section.block.kind)
    expect(section.block.children).toEqual([])
  })

  test('an empty task is a task', () => {
    const [section] = parseCard('- [ ] \n- [x]\n- [ ] todo')
    if (section.block.kind !== 'list') throw new Error(section.block.kind)
    expect(section.block.items.map((i) => i.checked)).toEqual([false, true, false])
    expect(section.block.items[0].children).toEqual([])
  })

  test('blank lines between items and inside them are counted', () => {
    const items = (markdown: string) => {
      const [section] = parseCard(markdown)
      if (section.block.kind !== 'list') throw new Error(section.block.kind)
      return section.block.items
    }
    expect(items('- a\n- b').map((i) => i.blankAfter)).toEqual([0, 0])
    expect(items('- a\n\n\n- b').map((i) => i.blankAfter)).toEqual([2, 0])
    expect(items('- a\n\n  b')[0].children.map((s) => s.blankAfter)).toEqual([1, 0])
  })

  test('what follows an empty quoted line, unquoted, is outside the quote', () => {
    const kinds = parseCard('> a\n>\nb').map((section) => section.block.kind)
    expect(kinds).toEqual(['quote', 'paragraph'])
  })

  test("a block's id is not shown, but in code", () => {
    const [text] = parseCard('text ^id\n\n```\ncode ^id\n```')
    expect(text.block).toMatchObject({ inlines: [{ text: 'text' }] })
    expect(parseCard('```\ncode ^id\n```')[0].block).toEqual({
      kind: 'code',
      text: 'code ^id',
    })
  })

  test('front matter has to open YAML', () => {
    const kinds = (markdown: string) => parseCard(markdown).map((section) => section.block.kind)
    expect(kinds('---\na: 1\n---\nb')).toEqual(['paragraph'])
    expect(kinds('---\n\nb\n\n---')).toEqual(['rule', 'paragraph', 'rule'])
  })

  test('an image on the web is an image, though its address names no type', () => {
    const [section] = parseCard('![图片](https://a.b/640?wx_fmt=png#i=0)')
    if (section.block.kind !== 'paragraph') throw new Error(section.block.kind)
    expect(section.block.inlines[0].image?.target).toBe('https://a.b/640?wx_fmt=png')
  })

  test('a link shows its alias, or the name of what it points to', () => {
    expect(linkText('note|alias')).toBe('alias')
    expect(linkText('folder/note.md')).toBe('note')
    expect(linkText('note#one')).toBe('note#one')
  })
})

describe('HTML in a card', () => {
  test('is shown as it is written', () => {
    const [text, block, comment] = parseCard('a<br>b <sup>2</sup>\n\n<div>\nx\n</div>\n\n<!-- c -->').map((s) => s.block)
    expect(text).toEqual({ kind: 'paragraph', inlines: [{ text: 'a<br>b <sup>2</sup>', flags: 0 }] })
    expect(block).toEqual({ kind: 'source', text: '<div>\nx\n</div>' })
    expect(comment).toEqual({ kind: 'source', text: '<!-- c -->' })
  })

  test('a comment in a line shows nothing', () => {
    const [heading] = parseCard('## Title <!--card:1-->')
    expect(heading.block).toMatchObject({ inlines: [{ text: 'Title ' }] })
  })
})

describe('breakOpportunities', () => {
  // Each case measured in Chrome (spike/break-oracle.mjs).
  const breaksIn = (text: string) =>
    [...breakOpportunities(text)]
      .filter((p) => p > 0 && p < text.length)
      .sort((a, b) => a - b)
      .map((p) => `${text.slice(0, p)}|${text.slice(p)}`)
  test('a hyphen before a digit, after a letter or digit only', () => {
    expect(breaksIn('2026-07')).toEqual(['2026-|07'])
    expect(breaksIn('(-1')).toEqual([])
  })
  test('ASCII pairs by Chrome’s table', () => {
    expect(breaksIn('logs/app')).toEqual([])
    expect(breaksIn('a--b')).toEqual(['a-|-b', 'a--|b'])
    expect(breaksIn('x,(y')).toEqual(['x,|(y'])
  })
  test('after spaces, always', () => {
    expect(breaksIn('资源 。')).toContain('资源 |。')
  })
  test('curly double quotes break as brackets, single ones do not', () => {
    expect(breaksIn('的“记”的')).toEqual(['的|“记”的', '的“记”|的'])
    expect(breaksIn('Let’s')).toEqual([])
  })
  test('before a full-width opening bracket after Latin', () => {
    expect(breaksIn('SSRI（选')).toContain('SSRI|（选')
  })
  test('before the prolonged sound mark', () => {
    expect(breaksIn('データ')).toEqual(['デ|ータ', 'デー|タ'])
  })
})

describe('breakLines', () => {
  test('breaks at spaces and drops the spaces it breaks at', () => {
    const lines = breakLines([{ text: 'aaa bbb ccc', flags: 0 }], 60, plain, measure)
    expect(texts(lines)).toEqual(['aaa bbb', 'ccc'])
  })

  test('breaks between CJK characters, never before a closing mark', () => {
    // Three characters fit; the comma would start the second line, so the
    // character before it goes down with it.
    const lines = breakLines([{ text: '一二三，四', flags: 0 }], 48, plain, measure)
    expect(texts(lines)).toEqual(['一二', '三，四'])
  })

  test('never after an opening mark', () => {
    const lines = breakLines([{ text: '一二（三）', flags: 0 }], 48, plain, measure)
    expect(texts(lines)[0]).toBe('一二')
  })

  test('sets adjacent full-width marks in an em and a half', () => {
    // "，「" gives up the comma's blank half, as the browser's
    // text-spacing-trim does, and the opening mark starts a new piece there.
    const [line] = breakLines([{ text: '前，「会', flags: 0 }], 200, plain, measure)
    expect(line.width).toBe(16 * 3.5)
    expect(line.pieces.map((p) => [p.text, p.x])).toEqual([
      ['前，', 0],
      ['「会', 24],
    ])
  })

  test('a closing bracket at the end of a line may overhang by half, a stop may not', () => {
    // Four characters are 64 wide, on a line 60 wide.
    const lines = (text: string) => texts(breakLines([{ text, flags: 0 }], 60, plain, measure))
    expect(lines('一二三）')).toEqual(['一二三）'])
    expect(lines('一二三。')).toEqual(['一二', '三。'])
    // Before a space it does not end the line: the space hangs after it.
    expect(lines('一二三） 四')[0]).toBe('一二')
  })

  test('a pair of marks gives up its room once, though the canvas trims it too', () => {
    // A canvas measures "）。" as an em and a half, as the browser sets it.
    const trimming = (text: string) => measure(text) - (text.includes('）。') ? 8 : 0)
    const [line] = breakLines([{ text: '坑）。三', flags: 0 }], 400, plain, trimming)
    expect(line.width).toBe(16 * 3.5)
  })

  test('an opening quote before an opening mark gives up room, a closing one does not', () => {
    const width = (text: string) => breakLines([{ text, flags: 0 }], 400, plain, measure)[0].width
    expect(width('“（')).toBeLessThan(width('“') + width('（'))
    expect(width('”（')).toBe(width('”') + width('（'))
  })

  test('cuts a word only when it is wider than the line', () => {
    const lines = breakLines([{ text: 'ab abcdefghij', flags: 0 }], 40, plain, measure)
    expect(texts(lines)).toEqual(['ab', 'abcde', 'fghij'])
  })

  test('honours hard breaks, and gives a pill its padding', () => {
    const lines = breakLines(
      [
        { text: 'a', flags: 0 },
        { text: '\n', flags: 0 },
        { text: 'code', flags: CODE },
      ],
      200,
      (flags) => ({ font: 'f', padX: flags & CODE ? 4 : 0 }),
      measure,
    )
    expect(texts(lines)).toEqual(['a', 'code'])
    expect(lines[1].pieces[0]).toMatchObject({ width: 32 + 8, padLeft: 4 })
  })

  test('a pill broken over two lines is padded at both ends of each', () => {
    const lines = breakLines([{ text: 'aaaa bbbb', flags: CODE }], 50, (flags) => ({ font: 'f', padX: flags & CODE ? 4 : 0 }), measure)
    expect(texts(lines)).toEqual(['aaaa', 'bbbb'])
    expect(lines[0].pieces[0]).toMatchObject({ width: 40, padLeft: 4 })
    expect(lines[1].pieces[0]).toMatchObject({ width: 40, padLeft: 4 })
  })

  test('a pill broken at a line end fits its text, its padding past the end', () => {
    // "aaaa" with its start padding is 36 of 38; padded at the break too it
    // is 40, which Chrome lets run past the line rather than cut the word.
    const lines = breakLines([{ text: 'aaaa bbbb', flags: CODE }], 38, (flags) => ({ font: 'f', padX: flags & CODE ? 4 : 0 }), measure)
    expect(texts(lines)).toEqual(['aaaa', 'bbbb'])
    expect(lines[0].pieces[0]).toMatchObject({ width: 40 })
  })

  test('a quote after CJK is not kerned against the Latin after it', () => {
    // "“A" kerns 2 units closer, measured together.
    const kerned = (text: string) => measure(text) - (text.includes('“A') ? 2 : 0)
    const widths = (text: string) => breakLines([{ text, flags: 0 }], 100, plain, kerned).map((l) => l.width)
    // Set among CJK, the quote is shaped with it and apart from "AI".
    expect(widths('断“AI')).toEqual([16 + 8 + 16])
    // After Latin, one run: kerned.
    expect(widths('x“AI')).toEqual([8 + 8 + 16 - 2])
  })
})

describe('contentWidths', () => {
  test('a pill broken in two is padded at both ends of each piece', () => {
    const styleOf = (flags: number) => ({
      font: 'f',
      padX: flags & CODE ? 3 : 0,
      linkIcon: 0,
    })
    // "aaaa" and "bb": the first padded before it and, broken, after it.
    const { min } = contentWidths([{ text: 'aaaa bb', flags: CODE }], styleOf, measure)
    expect(min).toBe(4 * 8 + 3 + 3)
  })
})

describe('layoutCard', () => {
  const style = (size: number, lineHeight: number): TextStyle => ({
    family: 'f',
    size,
    weight: 400,
    italic: false,
    color: 'black',
    lineHeight,
    baseline: (lineHeight - size * 1.2) / 2 + size,
  })
  const body = style(15, 24)
  const line = { width: 1, color: 'grey' }
  const GRID = [line, line, line, line] as const
  const tokens: TypesetTokens = {
    inset: { top: 17, right: 21, bottom: 17, left: 21 },
    plainInset: { top: 2, right: 4, bottom: 0, left: 4 },
    body,
    headings: [style(20, 27), style(17, 24), style(15, 22), style(15, 22), style(14, 21), style(13, 20)],
    boldWeight: 650,
    linkColor: 'blue',
    linkLine: { color: 'blue', offset: 3, width: 1 },
    highlight: { background: 'yellow', padX: 0, padY: 0, radius: 2 },
    muted: 'grey',
    code: {
      color: 'black',
      background: 'grey',
      scale: 0.86,
      family: 'mono',
      padX: 3,
      radius: 4,
    },
    tag: {
      color: 'blue',
      background: 'lightblue',
      scale: 0.86,
      family: null,
      padX: 6,
      radius: 9,
    },
    list: { digit: 9, pixel: 1, color: 'black' },
    task: {
      room: 21,
      size: 12,
      radius: 3,
      border: 'grey',
      borderWidth: 1,
      checked: 'blue',
      mark: 'white',
      top: 6,
      doneColor: 'grey',
    },
    quote: {
      left: 0,
      right: 0,
      barWidth: 3,
      barColor: 'grey',
      indent: 24,
      color: 'grey',
    },
    callout: {
      radius: 8,
      padX: 14,
      padY: 12,
      titleGap: 4,
      padBottom: 36,
      barWidth: 3,
      title: { ...body, size: 15, lineHeight: 19.5, weight: 650 },
      titleIndent: 20,
      icon: 16,
      types: { note: { color: 'blue', background: 'lightblue', icon: [] } },
    },
    codeBlock: {
      family: 'mono',
      size: 13,
      lineHeight: 20,
      baseline: 15,
      color: 'black',
      background: 'grey',
      radius: 6,
      padX: 16,
      padY: 24,
      wrap: true,
    },
    table: {
      frame: { width: 0, color: 'grey' },
      collapse: true,
      spacing: 0,
      borders: {
        header: { first: GRID, last: GRID },
        body: { first: GRID, last: GRID },
      },
      padX: 8,
      padY: 4,
      marginY: 16,
      header: { ...body, weight: 650 },
      cell: body,
      headerAlign: 'left',
      align: 'left',
      headerMinWidth: 0,
      minWidth: 0,
      headerBackground: 'transparent',
      rowBackgrounds: ['transparent', 'transparent'],
    },
    rule: { color: 'grey', thickness: 1 },
    embed: 'grey',
    image: { border: { width: 0, color: 'grey' }, radius: 0 },
    emoji: 1,
    math: { margin: 0.7, padding: 0.3 },
  }
  const metrics = (font: string) => {
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 15)
    return { ascent: size * 0.8, descent: size * 0.2 }
  }
  const run = (markdown: string, height = 1000) =>
    layoutCard({
      sections: parseCard(markdown),
      width: 300,
      height,
      tokens,
      plain: false,
      color: null,
      measure,
      metrics,
    })
  const textOps = (ops: ReturnType<typeof run>) => ops.filter((op) => op.op === 'text')

  test('starts at the inset and spaces blocks by their blank lines', () => {
    const ops = textOps(run('# Title\none\n\ntwo'))
    expect(ops.map((op) => op.op === 'text' && op.text)).toEqual(['Title', 'one', 'two'])
    const [title, one, two] = ops
    if (title.op !== 'text' || one.op !== 'text' || two.op !== 'text') return
    expect(title.x).toBe(21)
    expect(title.font).toContain('20px')
    // The heading's line, then the paragraph's, then one blank line.
    // Each baseline where its style puts it: a 27-high line, then the
    // paragraph's 24.
    expect(one.y - title.y).toBe(27 + 18 - 21.5)
    expect(two.y - one.y).toBe(24 * 2)
  })

  test('says where each block starts and where the content ends', () => {
    const laid = layoutCardWith({
      sections: parseCard('# Title\none\n\ntwo'),
      width: 300,
      height: 1000,
      tokens,
      plain: false,
      color: null,
      measure,
      metrics,
    })
    // The heading and the paragraph after it, with no blank line between,
    // are two blocks; each starts where the one before ended.
    expect(laid.blocks.filter((_, i) => i % 2 === 0)).toEqual([0, 1, 3])
    const tops = laid.blocks.filter((_, i) => i % 2 === 1)
    expect(tops[0]).toBe(17)
    expect(tops[1]).toBe(17 + 27)
    expect(tops[2]).toBe(17 + 27 + 24 * 2)
    expect(laid.end).toBe(17 + 27 + 24 * 3)
  })

  test('stops at the bottom edge', () => {
    const many = Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\n\n')
    expect(textOps(run(many, 200)).length).toBeLessThan(6)
  })

  test('draws markers for bullets, numbers and tasks', () => {
    const ops = run('- a\n\n1. b\n\n- [x] c')
    expect(ops.some((op) => op.op === 'text' && op.text === '•')).toBe(true)
    expect(ops.some((op) => op.op === 'text' && op.text === '1.')).toBe(true)
    expect(ops.some((op) => op.op === 'icon')).toBe(true)
    // A done task is struck through.
    expect(ops.some((op) => op.op === 'line')).toBe(true)
  })

  test("a list's text starts after a box as wide as its widest marker", () => {
    const textX = (markdown: string) => {
      const op = textOps(run(markdown)).find((o) => o.op === 'text' && o.text === 'a')
      return op?.op === 'text' ? op.x - tokens.inset.left : null
    }
    expect(textX('- a')).toBe(18)
    expect(textX('1. a')).toBe(27)
    expect(textX('9. a\n10. b')).toBe(36)
    expect(textX('- [ ] a')).toBe(21)
  })

  describe('math', () => {
    const piece = (width: number, height: number, depth: number, after: number | 'newline' = 0) => ({
      width,
      height,
      depth,
      after,
      shapes: [
        {
          kind: 'rect' as const,
          x: 0,
          y: -height,
          width,
          height: height + depth,
          color: null,
        },
      ],
    })
    const layouts: Record<string, MathLayout> = {
      // Two pieces a line may break between.
      Ix: {
        paths: [],
        pieces: [piece(2, 1.5, 0.5, 0.222), piece(1, 0.7, 0.2)],
      },
      Dy: { paths: [], pieces: [piece(4, 1, 0.6)] },
    }
    const runMath = (markdown: string, width = 300) =>
      layoutCard({
        sections: parseCard(markdown),
        width,
        height: 1000,
        tokens,
        plain: false,
        color: null,
        measure,
        metrics,
        math: (formula) => layouts[mathKey(formula)] ?? null,
      })
    const mathOps = (ops: ReturnType<typeof runMath>) => ops.flatMap((op) => (op.op === 'math' ? [op] : []))

    test('an inline formula sits on the baseline, its pieces its own gaps apart', () => {
      const ops = runMath('a $x$ b\n\nnext')
      const [first, second] = mathOps(ops)
      expect(first.size).toBe(15)
      expect(second.x - first.x).toBeCloseTo((2 + 0.222) * 15)
      // Taller than the line: the baseline is pushed down to fit it…
      const top = tokens.inset.top
      expect(first.y).toBeCloseTo(top + 1.5 * 15)
      // …and deeper too: the next block starts below its depth.
      const next = ops.find((op) => op.op === 'text' && op.text === 'next')
      expect(next?.op === 'text' && next.y).toBeCloseTo(top + 1.5 * 15 + 0.5 * 15 + 24 + body.baseline)
    })

    test('a line breaks between the pieces of a formula, the gap left behind', () => {
      // Room for the first piece but not the second after it.
      const ops = runMath('$x$', tokens.inset.left + 2 * 15 + 10 + 21)
      const [first, second] = mathOps(ops)
      expect(second.x).toBe(first.x)
      expect(second.y).toBeGreaterThan(first.y)
    })

    test('a display formula is a block of its own, centred, its margin around it', () => {
      const ops = runMath('$$y$$\n\nafter')
      const [display] = mathOps(ops)
      const inner = 300 - tokens.inset.left - tokens.inset.right
      expect(display.x).toBeCloseTo(tokens.inset.left + (inner - 4 * 15) / 2)
      const margin = (0.7 + 0.3) * 15
      expect(display.y).toBeCloseTo(tokens.inset.top + margin + body.baseline)
      const after = ops.find((op) => op.op === 'text' && op.text === 'after')
      expect(after?.op === 'text' && after.y).toBeCloseTo(display.y + Math.max(24 - body.baseline, 0.6 * 15) + margin + 24 + body.baseline)
    })

    test('a formula not laid out is left out', () => {
      expect(mathOps(runMath('$zzz$ text'))).toEqual([])
    })
  })
})

describe('images', () => {
  test('an embed is an image in its line, sized by its own size', () => {
    const [section] = parseCard('a ![[pic.png|200]] b')
    if (section.block.kind !== 'paragraph') throw new Error('paragraph')
    expect(section.block.inlines.find((i) => i.image)?.image).toEqual({
      target: 'pic.png',
      width: 200,
      height: null,
    })
    expect(parseCard('![[note]]')[0].block.kind).toBe('embed')
  })

  test('a line with an image stands on it: the baseline drops by its height', () => {
    const ops = layoutCard({
      sections: parseCard('![[pic.png]]\nafter'),
      width: 300,
      height: 2000,
      tokens: {
        ...({} as TypesetTokens),
        inset: { top: 0, right: 0, bottom: 0, left: 0 },
        plainInset: { top: 0, right: 0, bottom: 0, left: 0 },
        body: {
          family: 'f',
          size: 15,
          weight: 400,
          italic: false,
          color: 'black',
          lineHeight: 24,
          baseline: 18,
        },
        boldWeight: 700,
        embed: 'grey',
        image: { border: { width: 0, color: 'grey' }, radius: 0 },
      } as TypesetTokens,
      plain: true,
      color: null,
      measure,
      metrics: () => ({ ascent: 12, descent: 3 }),
      images: () => ({ w: 600, h: 300 }),
    })
    const image = ops.find((op) => op.op === 'image')
    // Never wider than its line; in proportion.
    expect(image).toMatchObject({ x: 0, y: 0, w: 300, h: 150 })
    const after = ops.find((op) => op.op === 'text' && op.text === 'after')
    // Its line: the image on the baseline, the line's descent below it.
    if (after?.op !== 'text') throw new Error('text')
    expect(after.y).toBeCloseTo(150 + (24 - 15) / 2 + 3 + 24 - 3 - (24 - 15) / 2, 0)
  })
})
