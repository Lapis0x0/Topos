import { pageScheme } from '@topos/core/client'

let nextId = 1

/** Mermaid, set up for the page's scheme. It loads with the first diagram. */
async function mermaid() {
  const { default: library } = await import('mermaid')
  const style = getComputedStyle(document.documentElement)
  library.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: pageScheme.current() === 'dark' ? 'dark' : 'neutral',
    fontFamily: style.getPropertyValue('--topos-font-sans'),
  })
  return library
}

/** Draw the diagrams written in `root`, each in place of its code. One that is not valid stays code. */
export function drawDiagrams(root: HTMLElement, onDraw: () => void): void {
  const blocks = [...root.querySelectorAll<HTMLElement>('pre > code.language-mermaid')]
  if (blocks.length === 0) return
  void (async () => {
    const library = await mermaid()
    let drawn = 0
    for (const code of blocks) {
      const source = code.textContent ?? ''
      if (!(await library.parse(source, { suppressErrors: true }))) continue
      const { svg } = await library.render(`topos-agent-diagram-${nextId++}`, source)
      if (!code.isConnected) return
      const diagram = document.createElement('div')
      diagram.className = 'topos-agent-mermaid'
      diagram.innerHTML = svg
      code.parentElement!.replaceWith(diagram)
      drawn++
    }
    if (drawn > 0) onDraw()
  })()
}
