import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  size?: 'sm' | 'md' | 'lg'
  variant?: 'ghost' | 'surface' | 'cobalt'
  active?: boolean
  badge?: number | boolean
  children: ReactNode
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      label,
      size = 'md',
      variant = 'ghost',
      active = false,
      badge,
      className = '',
      type = 'button',
      children,
      ...rest
    },
    ref,
  ) {
    const classes = [
      'rn-icon-btn',
      `rn-icon-btn--${size}`,
      `rn-icon-btn--${variant}`,
      active ? 'is-active' : '',
      className,
    ]
      .filter(Boolean)
      .join(' ')

    const showNumericBadge = typeof badge === 'number' && badge > 0
    const showDotBadge = badge === true

    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        aria-pressed={rest['aria-pressed'] ?? (active ? true : undefined)}
        data-active={active || undefined}
        className={classes}
        {...rest}
      >
        <span className="rn-icon-btn__glyph" aria-hidden="true">
          {children}
        </span>
        {showNumericBadge && (
          <span className="rn-icon-btn__badge" aria-hidden="true">
            {badge > 9 ? '9+' : badge}
          </span>
        )}
        {showDotBadge && <span className="rn-icon-btn__dot" aria-hidden="true" />}
      </button>
    )
  },
)
