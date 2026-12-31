import { memo, useCallback, useEffect, useRef, useState } from 'react'

import { ObsidianMarkdown } from './ObsidianMarkdown.tsx'
import StreamingMarkdown from './StreamingMarkdown.tsx'

type GenerationState = 'streaming' | 'completed' | 'aborted' | 'error'

const TransitioningMarkdown = memo(function TransitioningMarkdown({
  content,
  scale = 'base',
  generationState,
}: {
  content: string
  scale?: 'xs' | 'sm' | 'base'
  generationState?: GenerationState
}) {
  const hasStreamed = useRef(false)
  const isStreaming = generationState === 'streaming'
  const [drained, setDrained] = useState(false)
  const handleDrained = useCallback(() => setDrained(true), [])

  useEffect(() => {
    if (isStreaming) {
      setDrained(false)
    }
  }, [isStreaming])

  if (isStreaming) {
    hasStreamed.current = true
    return <StreamingMarkdown content={content} scale={scale} animateIncrementalText />
  }

  // The buffer still holds text the reader hasn't seen. Keep the same
  // StreamingMarkdown instance mounted so it can play the remainder out, rather
  // than swapping in the fully rendered message and making it appear at once.
  if (hasStreamed.current && !drained) {
    return <StreamingMarkdown content={content} scale={scale} animateIncrementalText draining onDrained={handleDrained} />
  }

  const initialFallback = hasStreamed.current ? <StreamingMarkdown content={content} scale={scale} /> : undefined

  return <ObsidianMarkdown content={content} scale={scale} initialFallback={initialFallback} />
})

export default TransitioningMarkdown
