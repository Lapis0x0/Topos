import { Sparkles } from '../../platform/icons.tsx'

type DotLoaderProps = {
  text?: string
  variant?: 'sparkles' | 'dots'
  className?: string
}

export default function DotLoader({ text = 'Thinking', variant = 'sparkles', className = '' }: DotLoaderProps) {
  if (variant === 'dots') {
    return (
      <span className={`topos-agent-dot-loader-minimal ${className}`.trim()} aria-label="Loading">
        <span />
        <span />
        <span />
      </span>
    )
  }

  return (
    <div className={`topos-agent-thinking-loader ${className}`.trim()} aria-label="Loading">
      <div className="topos-agent-thinking-icon">
        <Sparkles className="topos-agent-thinking-icon-svg" size={20} />
      </div>
      <div className="topos-agent-thinking-text">{text}</div>
    </div>
  )
}
