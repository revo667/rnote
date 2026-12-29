import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  leadingIcon?: ReactNode
  trailingIcon?: ReactNode
  shortcut?: string[]
  active?: boolean
  fullWidth?: boolean
  loading?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    leadingIcon,
    trailingIcon,
    shortcut,
    active = false,
    fullWidth = false,
    loading = false,
    disabled,
    className = '',
    children,
    type = 'button',
    ...rest
  },
  ref,
) {
  const classes = [
    'rn-btn',
    `rn-btn--${variant}`,
    `rn-btn--${size}`,
    active ? 'is-active' : '',
    fullWidth ? 'rn-btn--full' : '',
    loading ? 'is-loading' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <button
      ref={ref}
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-active={active || undefined}
      {...rest}
    >
      {leadingIcon && <span className="rn-btn__icon" aria-hidden="true">{leadingIcon}</span>}
      <span className="rn-btn__label">{children}</span>
      {trailingIcon && <span className="rn-btn__icon" aria-hidden="true">{trailingIcon}</span>}
      {shortcut && shortcut.length > 0 && (
        <span className="rn-kbd-group" aria-hidden="true">
          {shortcut.map((key, index) => (
            <kbd key={`${key}-${index}`} className="rn-kbd">
              {key}
            </kbd>
          ))}
        </span>
      )}
    </button>
  )
})
