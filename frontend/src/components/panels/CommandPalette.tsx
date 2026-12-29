import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { matchesQuery } from '../../domain/text'
import type { CommandAction } from '../../design/types'
import { useVisuals } from '../layout/AppShell'

const FILTER_GROUPS: Array<'All' | CommandAction['group']> = [
  'All',
  'Notes',
  'Tasks',
  'Calendar',
  'AI',
  'Navigation',
  'Workspace',
]

export interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  actions: CommandAction[]
}

export function CommandPalette({ open, onClose, actions }: CommandPaletteProps) {
  const { Icon } = useVisuals()
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<'All' | CommandAction['group']>('All')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setGroup('All')
    setActiveIndex(0)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [open])

  const filtered = useMemo(() => {
    return actions.filter((action) => {
      if (group !== 'All' && action.group !== group) return false
      if (!query.trim()) return true
      const combined = `${action.title} ${action.subtitle ?? ''} ${action.keywords ?? ''} ${action.group}`
      return matchesQuery(combined, query)
    })
  }, [actions, group, query])

  useEffect(() => {
    setActiveIndex(0)
  }, [query, group])

  if (!open) return null

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (filtered.length > 0) {
        setActiveIndex((prev) => (prev + 1) % filtered.length)
      }
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (filtered.length > 0) {
        setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length)
      }
      return
    }
    if (event.key === 'Tab') {
      event.preventDefault()
      const idx = FILTER_GROUPS.indexOf(group)
      const next =
        FILTER_GROUPS[
          (idx + (event.shiftKey ? -1 : 1) + FILTER_GROUPS.length) %
            FILTER_GROUPS.length
        ]
      if (next) setGroup(next)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const selected = filtered[activeIndex]
      if (selected) {
        selected.onSelect()
        onClose()
      }
    }
  }

  return (
    <div
      className="rn-palette-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        className="rn-palette"
        onKeyDown={handleKeyDown}
      >
        <div className="rn-palette__search">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to note, task, schedule, or run command… (Türkçe destekli)"
            aria-label="Search commands and vault"
            className="rn-palette__input"
          />
          <kbd className="rn-kbd">Esc</kbd>
        </div>

        <div className="rn-palette__tabs" role="tablist" aria-label="Result category">
          {FILTER_GROUPS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={group === tab}
              className={`rn-palette__tab ${group === tab ? 'is-active' : ''}`.trim()}
              onClick={() => setGroup(tab)}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="rn-palette__list" role="listbox" aria-label="Matching commands">
          {filtered.map((item, idx) => {
            const selected = idx === activeIndex
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={selected}
                className={`rn-palette__item ${selected ? 'is-selected' : ''}`.trim()}
                onPointerMove={() => setActiveIndex(idx)}
                onClick={() => {
                  item.onSelect()
                  onClose()
                }}
              >
                <span className="rn-palette__item-icon" aria-hidden="true">
                  <Icon name={item.icon} size={15} />
                </span>
                <span className="rn-palette__item-body">
                  <span className="rn-palette__item-title">{item.title}</span>
                  {item.subtitle && (
                    <span className="rn-palette__item-sub">{item.subtitle}</span>
                  )}
                </span>
                <span className="rn-palette__item-group">{item.group}</span>
                {item.shortcut && item.shortcut.length > 0 && (
                  <span className="rn-kbd-group" aria-hidden="true">
                    {item.shortcut.map((k, kIdx) => (
                      <kbd key={`${k}-${kIdx}`} className="rn-kbd">
                        {k}
                      </kbd>
                    ))}
                  </span>
                )}
              </button>
            )
          })}

          {filtered.length === 0 && (
            <div className="rn-palette__empty">
              <span>No matching notes, tasks, or commands for “{query}”.</span>
            </div>
          )}
        </div>

        <footer className="rn-palette__foot" aria-hidden="true">
          <span>↑↓ Navigate</span>
          <span>↵ Execute</span>
          <span>⇥ Cycle Filter</span>
          <span>Esc Close</span>
        </footer>
      </div>
    </div>
  )
}
