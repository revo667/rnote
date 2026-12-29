import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import type { TreeItem } from '../../domain/tree'

export interface DropSpot {
  side: 'into' | 'before' | 'after'
  target: TreeItem
}

export interface TreeDragOptions {
  /** How many items go along with this one, itself included */
  countOf: (item: TreeItem) => number
  canDrop: (item: TreeItem, spot: DropSpot) => boolean
  onDrop: (item: TreeItem, spot: DropSpot) => void
  /** The pointer rests on a home while dragging, so it can open */
  onLinger: (home: TreeItem) => void
}

const START = 5
const LINGER = 650
const EDGE = 36
const INDENT = 16

const parse = (key: string): TreeItem => {
  const at = key.indexOf(':')
  return { kind: key.slice(0, at) as TreeItem['kind'], id: key.slice(at + 1) }
}

interface Found extends DropSpot {
  /** Lights up when the item goes into it */
  home?: HTMLElement
  /** Where the line is drawn when the item goes between two rows */
  line?: { x: number; y: number; width: number }
}

const level = (row: HTMLElement) => Number(row.getAttribute('aria-level'))

/** The space or the gap between rows at this point */
function spotAt(root: HTMLElement, x: number, y: number): Found | null {
  const under = document.elementFromPoint(x, y)
  if (!under || !root.contains(under)) return null
  const tree = under.closest<HTMLElement>('.rn-tree')
  if (!tree) {
    const block = under.closest<HTMLElement>('[data-drop]')
    if (!block) return null
    const key = block.dataset.drop!
    return { side: 'into', target: parse(key), home: block.querySelector<HTMLElement>(`[data-home="${CSS.escape(key)}"]`) ?? undefined }
  }
  const rows = [...tree.querySelectorAll<HTMLElement>('[data-drag]')]
  const distance = (row: HTMLElement) => {
    const box = row.getBoundingClientRect()
    return Math.max(box.top - y, y - box.bottom, 0)
  }
  let at = rows.indexOf(under.closest<HTMLElement>('[data-drag]')!)
  if (at < 0) at = rows.reduce((best, row, i) => (distance(row) < distance(rows[best]) ? i : best), 0)
  const row = rows[at]
  if (!row) return null

  const box = row.getBoundingClientRect()
  const part = (y - box.top) / box.height
  const edge = row.dataset.home ? 1 / 3 : 1 / 2
  if (part >= edge && part <= 1 - edge && row.dataset.home) return { side: 'into', target: parse(row.dataset.drag!), home: row }

  const left = tree.getBoundingClientRect().left
  const between = (side: 'before' | 'after', target: HTMLElement, lineY: number): Found => {
    const lineX = left + 6 + (level(target) - 1) * INDENT
    return { side, target: parse(target.dataset.drag!), line: { x: lineX, y: lineY, width: tree.clientWidth - (lineX - left) } }
  }
  if (part < edge) return between('before', row, box.top)
  const next = rows[at + 1]
  // Below an open folder is above the first thing in it
  if (next && level(next) > level(row)) return between('before', next, box.bottom)
  // At the end of a folder the pointer can go left to leave it
  const wanted = Math.floor((x - left) / INDENT)
  const depth = Math.min(level(row), Math.max(next ? level(next) : 1, wanted))
  const target = rows.slice(0, at + 1).findLast((r) => level(r) === depth) ?? row
  return between('after', target, box.bottom)
}

/**
 * Moves rows with the mouse: into a folder or a space (`data-home`), or between two rows.
 * `data-drag` marks the rows, `data-drop` the block of a space.
 */
export function useTreeDrag(options: TreeDragOptions) {
  const latest = useRef(options)
  latest.current = options
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  return (down: ReactPointerEvent<HTMLElement>) => {
    const pressed = down.target as HTMLElement
    const row = pressed.closest<HTMLElement>('[data-drag]')
    if (down.button !== 0 || !row || pressed.closest('.rn-tree__quick-btn, .rn-space-action, .rn-menu')) return
    stop.current?.()

    const item = parse(row.dataset.drag!)
    const root = down.currentTarget
    const scroller = root.closest<HTMLElement>('.rn-explorer__scroll')
    const start = { x: down.clientX, y: down.clientY }
    let at = start
    let ghost: HTMLElement | null = null
    let line: HTMLElement | null = null
    let spot: Found | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let frame = 0

    const look = () => {
      const found = spotAt(root, at.x, at.y)
      const next = found && latest.current.canDrop(item, found) ? found : null
      const same = next?.side === spot?.side && next?.target.id === spot?.target.id
      if (!same || next?.home !== spot?.home) {
        spot?.home?.classList.remove('is-drop-target')
        next?.home?.classList.add('is-drop-target')
        clearTimeout(timer)
        if (next?.side === 'into') timer = setTimeout(() => latest.current.onLinger(next.target), LINGER)
      }
      spot = next
      if (!line) return
      line.hidden = !next?.line
      if (next?.line) {
        line.style.transform = `translate(${next.line.x}px, ${next.line.y - 1}px)`
        line.style.width = `${next.line.width}px`
      }
    }
    // Long lists scroll while the pointer is held near their end
    const scroll = () => {
      if (scroller) {
        const box = scroller.getBoundingClientRect()
        const by = at.y < box.top + EDGE ? -8 : at.y > box.bottom - EDGE ? 8 : 0
        if (by) {
          scroller.scrollTop += by
          look()
        }
      }
      frame = requestAnimationFrame(scroll)
    }
    const end = () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      spot?.home?.classList.remove('is-drop-target')
      row.classList.remove('is-dragged')
      ghost?.remove()
      line?.remove()
      document.documentElement.classList.remove('rn-dragging')
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('blur', end)
      window.removeEventListener('keydown', key, true)
      stop.current = null
    }
    const move = (e: PointerEvent) => {
      at = { x: e.clientX, y: e.clientY }
      if (!ghost) {
        if (Math.hypot(at.x - start.x, at.y - start.y) < START) return
        ghost = document.createElement('div')
        ghost.className = 'rn-drag-ghost'
        const count = latest.current.countOf(item)
        ghost.textContent = count > 1 ? `${count} items` : (row.dataset.name ?? '')
        line = document.createElement('div')
        line.className = 'rn-drop-line'
        document.body.append(line, ghost)
        row.classList.add('is-dragged')
        document.documentElement.classList.add('rn-dragging')
        frame = requestAnimationFrame(scroll)
      }
      e.preventDefault()
      ghost.style.transform = `translate(${at.x + 12}px, ${at.y + 8}px)`
      look()
    }
    const up = () => {
      const target = ghost ? spot : null
      if (ghost) {
        // Letting go is not a click on the row
        const swallow = (e: MouseEvent) => {
          e.stopPropagation()
          e.preventDefault()
        }
        window.addEventListener('click', swallow, { capture: true, once: true })
        setTimeout(() => window.removeEventListener('click', swallow, true))
      }
      end()
      if (target) latest.current.onDrop(item, target)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !ghost) return
      e.preventDefault()
      e.stopPropagation()
      end()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', end)
    window.addEventListener('blur', end)
    window.addEventListener('keydown', key, true)
    stop.current = end
  }
}
