import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** A menu at a point of the window. The board cuts off what leaves it, so the menu lives outside. */
export function CardMenu({ x, y, onClose, children }: { x: number; y: number; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useLayoutEffect(() => {
    const panel = ref.current!
    const { width, height } = panel.getBoundingClientRect()
    panel.style.left = `${Math.max(8, Math.min(x, window.innerWidth - width - 8))}px`
    panel.style.top = `${Math.max(8, Math.min(y, window.innerHeight - height - 8))}px`
    const before = document.activeElement as HTMLElement | null
    panel.querySelector<HTMLElement>('button')?.focus()
    const outside = (e: Event) => !panel.contains(e.target as Node) && close.current()
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('wheel', outside, true)
    window.addEventListener('blur', outside)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('wheel', outside, true)
      window.removeEventListener('blur', outside)
      if (panel.contains(document.activeElement)) before?.focus()
    }
  }, [x, y])
  const keys = (e: KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      return onClose()
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')]
    const at = items.indexOf(document.activeElement as HTMLElement)
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
  }
  return createPortal(
    <div ref={ref} role="menu" aria-label="Card" className="rn-menu__popover rn-mind-menu" onKeyDown={keys} onContextMenu={(e) => e.preventDefault()}>
      {children}
    </div>,
    document.body,
  )
}
