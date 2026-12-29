import type { WordmarkProps } from '../../design/types'

export function Wordmark({ subtitle, compact, className = '' }: WordmarkProps) {
  return (
    <span
      className={`rn-wordmark ${compact ? 'rn-wordmark--compact' : ''} ${className}`.trim()}
      data-visual-slot="wordmark"
    >
      <span className="rn-wordmark__text">rnote</span>
      {subtitle && <span className="rn-wordmark__sub">{subtitle}</span>}
    </span>
  )
}
