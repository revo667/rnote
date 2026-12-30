import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'

export interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  maxWidth?: number
  footer?: ReactNode
  children: ReactNode
}

export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 520,
  footer,
  children,
}: DialogProps) {
  const titleId = useId()
  const descId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    previousFocusRef.current = document.activeElement as HTMLElement | null
    // The close button comes first in the markup; a field is where typing should go.
    const panel = panelRef.current
    const focusable =
      panel?.querySelector<HTMLElement>('[data-dialog-focus="true"]') ??
      panel?.querySelector<HTMLElement>('input:not(:disabled), textarea:not(:disabled), select:not(:disabled)') ??
      panel?.querySelector<HTMLElement>('button:not(:disabled), [tabindex]:not([tabindex="-1"])')
    focusable?.focus()
    return () => {
      previousFocusRef.current?.focus()
    }
  }, [open])

  if (!open) return null

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab') return
    const focusables = [
      ...(panelRef.current?.querySelectorAll<HTMLElement>(
        'input:not(:disabled), textarea:not(:disabled), select:not(:disabled), button:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ) ?? []),
    ]
    if (!focusables.length) return
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  return (
    <div
      className="rn-dialog-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? descId : undefined}
        className="rn-dialog"
        style={{ maxWidth: `${maxWidth}px` }}
        onKeyDown={handleKeyDown}
      >
        <header className="rn-dialog__header">
          <div>
            <h2 id={titleId} className="rn-dialog__title">
              {title}
            </h2>
            {subtitle && (
              <p id={descId} className="rn-dialog__subtitle">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            className="rn-icon-btn rn-icon-btn--sm rn-icon-btn--ghost"
            aria-label="Close dialog"
            onClick={onClose}
          >
            ✕
          </button>
        </header>
        <div className="rn-dialog__body">{children}</div>
        {footer && <footer className="rn-dialog__footer">{footer}</footer>}
      </div>
    </div>
  )
}
