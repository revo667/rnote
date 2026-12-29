import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'

export interface MenuProps {
  label: string
  trigger: ReactNode
  triggerClassName?: string
  align?: 'start' | 'end'
  width?: number
  onOpenChange?: (open: boolean) => void
  children: (close: () => void) => ReactNode
}

export function Menu({
  label,
  trigger,
  triggerClassName = '',
  align = 'start',
  width,
  onOpenChange,
  children,
}: MenuProps) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const setMenuOpen = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }

  const close = () => {
    setMenuOpen(false)
    triggerRef.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    const handleOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
        onOpenChange?.(false)
      }
    }
    window.addEventListener('pointerdown', handleOutside)
    const panel = rootRef.current?.querySelector<HTMLElement>('.rn-menu__popover')
    const initialTarget =
      panel?.querySelector<HTMLElement>('[aria-checked="true"]:not(:disabled)') ??
      panel?.querySelector<HTMLElement>('button:not(:disabled)')
    initialTarget?.focus()
    // In a list that scrolls the end of the menu may be out of sight
    panel?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    return () => window.removeEventListener('pointerdown', handleOutside)
  }, [open, onOpenChange])

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
      return
    }
    if (
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return
    }
    event.preventDefault()
    const items = [
      ...(rootRef.current?.querySelectorAll<HTMLElement>(
        '.rn-menu__popover button:not(:disabled)',
      ) ?? []),
    ]
    if (!items.length) return
    if (event.key === 'Home') {
      items[0]?.focus()
      return
    }
    if (event.key === 'End') {
      items[items.length - 1]?.focus()
      return
    }
    const currentIndex = items.indexOf(document.activeElement as HTMLElement)
    const step = event.key === 'ArrowDown' ? 1 : -1
    const nextIndex = (currentIndex + step + items.length) % items.length
    items[nextIndex]?.focus()
  }

  return (
    <div className="rn-menu" ref={rootRef} onKeyDown={handleKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className={`rn-menu__trigger ${triggerClassName}`.trim()}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setMenuOpen(!open)}
      >
        {trigger}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className={`rn-menu__popover rn-menu__popover--${align}`}
          style={width ? { minWidth: `${width}px` } : undefined}
        >
          {children(close)}
        </div>
      )}
    </div>
  )
}

export interface MenuItemProps {
  icon?: ReactNode
  title: string
  description?: string
  shortcut?: string[]
  selected?: boolean
  danger?: boolean
  disabled?: boolean
  autoFocus?: boolean
  onSelect: () => void
}

export function MenuItem({
  icon,
  title,
  description,
  shortcut,
  selected,
  danger = false,
  disabled = false,
  autoFocus,
  onSelect,
}: MenuItemProps) {
  return (
    <button
      type="button"
      role={selected !== undefined ? 'menuitemradio' : 'menuitem'}
      aria-checked={selected}
      disabled={disabled}
      autoFocus={autoFocus}
      className={`rn-menu__item ${selected ? 'is-selected' : ''} ${danger ? 'is-danger' : ''}`.trim()}
      onClick={onSelect}
    >
      {icon && (
        <span className="rn-menu__item-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="rn-menu__item-body">
        <span className="rn-menu__item-title">{title}</span>
        {description && <span className="rn-menu__item-desc">{description}</span>}
      </span>
      {shortcut && shortcut.length > 0 && (
        <span className="rn-kbd-group" aria-hidden="true">
          {shortcut.map((key, idx) => (
            <kbd key={`${key}-${idx}`} className="rn-kbd">
              {key}
            </kbd>
          ))}
        </span>
      )}
      {selected && (
        <span className="rn-menu__check" aria-hidden="true">
          ●
        </span>
      )}
    </button>
  )
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="rn-menu__label">{children}</div>
}

export function MenuSeparator() {
  return <div role="separator" className="rn-menu__separator" />
}
