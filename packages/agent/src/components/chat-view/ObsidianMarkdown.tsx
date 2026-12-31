import { type ReactNode, memo, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { useApp } from '../../contexts/app-context.tsx'
import { useLanguage } from '../../contexts/language-context.tsx'

import { setupMermaidViewers } from './MermaidViewer.tsx'
import { annotateRenderedSources, copySelectedRenderedSource } from './rendered-source-copy.ts'

type ObsidianMarkdownProps = {
  content: string
  scale?: 'xs' | 'sm' | 'base'
  initialFallback?: ReactNode
}

/**
 * Finished Markdown, drawn by the renderer notes use. `initialFallback` is
 * what streamed in until now: it stays in view until the first drawing is
 * there, so that the text does not blink when the answer ends.
 */
const ObsidianMarkdown = memo(function ObsidianMarkdown({ content, scale = 'base', initialFallback }: ObsidianMarkdownProps) {
  const app = useApp()
  const { t } = useLanguage()
  const containerRef = useRef<HTMLDivElement>(null)
  const hasInitialFallback = initialFallback !== undefined
  const [initialRenderComplete, setInitialRenderComplete] = useState(!hasInitialFallback)

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return
    const stop = app.renderMarkdown(container, content, app.workspace.getActiveFile()?.path ?? '', () =>
      annotateRenderedSources(container, content),
    )
    setInitialRenderComplete(true)
    const handleCopy = (event: ClipboardEvent) => copySelectedRenderedSource(event, container, content)
    container.addEventListener('copy', handleCopy)
    return () => {
      container.removeEventListener('copy', handleCopy)
      stop()
    }
  }, [app, content])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    return setupMermaidViewers(app, container, t('chat.mermaidControls.open', 'Open diagram viewer'))
  }, [app, t])

  const renderedMarkdown = (
    <div
      ref={containerRef}
      className={`topos-agent-markdown-rendered topos-agent-scale-${scale}${hasInitialFallback ? ' topos-agent-markdown-handoff-final' : ''}`}
      aria-hidden={hasInitialFallback && !initialRenderComplete}
    />
  )

  if (!hasInitialFallback) {
    return renderedMarkdown
  }

  return (
    <div className={`topos-agent-markdown-handoff ${initialRenderComplete ? 'topos-agent-is-complete' : 'topos-agent-is-pending'}`}>
      <div className="topos-agent-markdown-handoff-fallback" aria-hidden={initialRenderComplete}>
        {initialFallback}
      </div>
      {renderedMarkdown}
    </div>
  )
})

function ObsidianCodeBlock({ content, language, scale = 'sm' }: { content: string; language?: string; scale?: 'xs' | 'sm' | 'base' }) {
  return (
    <div className="topos-agent-obsidian-code-block">
      <ObsidianMarkdown content={`\`\`\`${language ?? ''}\n${content}\n\`\`\``} scale={scale} />
    </div>
  )
}

export { ObsidianCodeBlock, ObsidianMarkdown }
