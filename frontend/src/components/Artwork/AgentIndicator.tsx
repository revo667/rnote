import type { AgentIndicatorProps } from '../../design/types'

export function AgentIndicator({ agent, status = 'idle', size = 18, className = '' }: AgentIndicatorProps) {
  return (
    <span
      className={`rn-agent-indicator rn-agent-indicator--${status} ${className}`.trim()}
      style={{ width: size, height: size }}
      data-visual-slot="agent-indicator"
      data-agent={agent}
      data-status={status}
      role="img"
      aria-label={agent + ' ' + status.replace('_', ' ')}
    >
      <span className="rn-agent-indicator__core" />
    </span>
  )
}
