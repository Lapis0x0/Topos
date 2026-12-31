import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { Root } from 'mdast'
import type { Math } from 'mdast-util-math'

import type { App } from '../../platform/app.ts'

import { markUnclosedDisplayMathNodes, normalizeDisplayMathDelimiters, renderStreamingMath } from './streamingMath.ts'

describe('renderStreamingMath', () => {
  const renderMath = vi.fn<App['renderMath']>()
  const app = { renderMath } as unknown as App
  const container = {} as HTMLElement

  beforeEach(() => {
    renderMath.mockReset()
  })

  it('renders formulas with the math engine of the application', () => {
    renderStreamingMath(app, container, 'x^2', false)

    expect(renderMath).toHaveBeenCalledWith(container, 'x^2', false)
  })

  it('keeps the raw formula when the engine rejects it', () => {
    renderMath.mockImplementation(() => {
      throw new Error('invalid math')
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    expect(() => renderStreamingMath(app, container, '\\invalid', false)).not.toThrow()
    warn.mockRestore()
  })
})

describe('markUnclosedDisplayMathNodes', () => {
  function createMathTree(source: string): { tree: Root; math: Math } {
    const math = {
      type: 'math',
      value: source.slice(2).replace(/\n?\$\$$/, ''),
      position: {
        start: { line: 1, column: 1, offset: 0 },
        end: { line: 1, column: source.length + 1, offset: source.length },
      },
    } as Math
    return {
      tree: { type: 'root', children: [math] },
      math,
    }
  }

  it('keeps an unclosed display formula out of MathJax', () => {
    const source = '$$\n\\begin{bmatrix} 1 & 2'
    const { tree, math } = createMathTree(source)

    markUnclosedDisplayMathNodes(tree, source)

    expect(math.data).toEqual({
      hName: 'div',
      hProperties: { className: ['topos-agent-streaming-math-pending'] },
      hChildren: [{ type: 'text', value: source }],
    })
  })

  it('leaves a closed display formula available to MathJax', () => {
    const source = '$$\nx^2\n$$'
    const { tree, math } = createMathTree(source)

    markUnclosedDisplayMathNodes(tree, source)

    expect(math.data).toBeUndefined()
  })
})

describe('normalizeDisplayMathDelimiters', () => {
  it('puts multiline display delimiters on their own lines', () => {
    expect(normalizeDisplayMathDelimiters('$$\\begin{pmatrix}\na & b \\\\\nc & d\n\\end{pmatrix}$$')).toBe(
      '$$\n\\begin{pmatrix}\na & b \\\\\nc & d\n\\end{pmatrix}\n$$',
    )
  })

  it('normalizes a same-line display formula', () => {
    expect(normalizeDisplayMathDelimiters('Before $$x^2$$ after')).toBe('Before \n$$\nx^2\n$$\n after')
  })

  it('does not change dollar pairs inside code', () => {
    const markdown = ['```sh', 'echo $$', '```', '', 'Use `$$x$$` literally.'].join('\n')

    expect(normalizeDisplayMathDelimiters(markdown)).toBe(markdown)
  })

  it('leaves an unclosed display formula unclosed', () => {
    expect(normalizeDisplayMathDelimiters('$$\\frac{1')).toBe('$$\n\\frac{1')
  })
})
