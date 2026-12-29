import { useId, useState, type ReactNode } from 'react'

export interface TooltipProps {
  content: string
  shortcut?: string[]
  side?: 'top' | 'right' | 'bottom' | 'left'
  children: ReactNode
}

export function Tooltip({
  content,
  shortcut,
  side = 'right',
  children,
}: TooltipProps) {
  const [visible, setVisible] = useState(false)
  const tooltipId = useId()

  return (
    <span
      className="rn-tooltip-wrap"
      onPointerEnter={() => setVisible(true)}
      onPointerLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
      aria-describedby={visible ? tooltipId : undefined}
    >
      {children}
      {visible && (
        <span
          id={tooltipId}
          role="tooltip"
          className={`rn-tooltip rn-tooltip--${side}`}
        >
          <span>{content}</span>
          {shortcut && shortcut.length > 0 && (
            <span className="rn-kbd-group" aria-hidden="true">
              {shortcut.map((key, idx) => (
                <kbd key={`${key}-${idx}`} className="rn-kbd">
                  {key}
                </kbd>
              ))}
            </span>
          )}
        </span>
      )}
    </span>
  )
}
