import type { ReactNode } from 'react'
import type { ViewState } from '../../design/types'

export interface EmptyStateProps {
  mode?: Exclude<ViewState, 'ready'>
  indexTag?: string
  title: string
  description: string
  artwork?: ReactNode
  primaryAction?: ReactNode
  secondaryAction?: ReactNode
  compact?: boolean
}

export function EmptyState({
  mode = 'empty',
  indexTag,
  title,
  description,
  artwork,
  primaryAction,
  secondaryAction,
  compact = false,
}: EmptyStateProps) {
  if (mode === 'loading') {
    return (
      <section
        className={`rn-state rn-state--loading ${compact ? 'rn-state--compact' : ''}`.trim()}
        aria-busy="true"
        aria-live="polite"
      >
        <span className="rn-eyebrow">{indexTag ?? '// LOADING LOCAL VAULT'}</span>
        <div className="rn-skeleton-stack" aria-hidden="true">
          <div className="rn-skeleton rn-skeleton--display" />
          <div className="rn-skeleton rn-skeleton--line" />
          <div className="rn-skeleton rn-skeleton--line rn-skeleton--short" />
          <div className="rn-skeleton-ledger">
            <div className="rn-skeleton rn-skeleton--row" />
            <div className="rn-skeleton rn-skeleton--row" />
            <div className="rn-skeleton rn-skeleton--row" />
          </div>
        </div>
        <p className="rn-sr-only">{title}</p>
      </section>
    )
  }

  return (
    <section
      className={`rn-state rn-state--${mode} ${compact ? 'rn-state--compact' : ''}`.trim()}
      role={mode === 'error' ? 'alert' : 'status'}
    >
      {artwork && (
        <div className="rn-state__artwork" data-visual-slot="artwork">
          {artwork}
        </div>
      )}
      <div className="rn-state__content">
        <span className="rn-eyebrow">
          {indexTag ?? (mode === 'error' ? '// LOCAL ENGINE FAULT' : '// ZERO RECORDS')}
        </span>
        <h3 className="rn-state__title">{title}</h3>
        <p className="rn-state__desc">{description}</p>
        {(primaryAction || secondaryAction) && (
          <div className="rn-state__actions">
            {primaryAction}
            {secondaryAction}
          </div>
        )}
      </div>
    </section>
  )
}
