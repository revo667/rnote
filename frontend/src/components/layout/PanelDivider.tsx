import { useRef, type KeyboardEvent, type PointerEvent } from 'react'

export interface PanelDividerProps {
  label: string
  side: 'left' | 'right'
  value: number
  min: number
  max: number
  defaultValue: number
  onChange: (nextWidth: number) => void
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)))
}

export function PanelDivider({
  label,
  side,
  value,
  min,
  max,
  defaultValue,
  onChange,
}: PanelDividerProps) {
  const dragOriginRef = useRef<{ startX: number; startWidth: number } | null>(null)

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragOriginRef.current = { startX: event.clientX, startWidth: value }
    document.body.dataset.resizing = 'col'
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragOriginRef.current) return
    const delta = event.clientX - dragOriginRef.current.startX
    const signedDelta = side === 'left' ? delta : -delta
    onChange(clamp(dragOriginRef.current.startWidth + signedDelta, min, max))
  }

  const finishPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragOriginRef.current) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    dragOriginRef.current = null
    delete document.body.dataset.resizing
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 32 : 12
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      const delta = side === 'left' ? -step : step
      onChange(clamp(value + delta, min, max))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      const delta = side === 'left' ? step : -step
      onChange(clamp(value + delta, min, max))
    } else if (event.key === 'Home') {
      event.preventDefault()
      onChange(min)
    } else if (event.key === 'End') {
      event.preventDefault()
      onChange(max)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      onChange(defaultValue)
    }
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      title="Drag to resize · Double-click or press Enter to reset"
      className={`rn-divider rn-divider--${side}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onDoubleClick={() => onChange(defaultValue)}
      onKeyDown={handleKeyDown}
    >
      <span className="rn-divider__line" aria-hidden="true" />
    </div>
  )
}
