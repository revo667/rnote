import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import type { SearchHitRecord } from '../../api/contracts'
import { matchesQuery } from '../../domain/text'
import { nearestEvent, timeLabel } from '../../domain/views'
import type {
  CalendarEventItem,
  NoteDocument,
  Space,
  TaskItem,
  ViewState,
} from '../../design/types'
import { useVisuals } from '../../components/layout/AppShell'
import { Button } from '../../components/primitives/Button'
import { EmptyState } from '../../components/primitives/EmptyState'

type SearchScope = 'all' | 'notes' | 'tasks' | 'calendar'

interface SearchHit {
  id: string
  kind: 'note' | 'task' | 'event'
  title: string
  excerpt: string
  meta: string
  spaceId: string
  tags: string[]
  targetId: string
}

export interface SearchViewProps {
  state?: ViewState
  initialQuery?: string
  notes?: NoteDocument[]
  tasks?: TaskItem[]
  events?: CalendarEventItem[]
  spaces?: Space[]
  onOpenNote?: (noteId: string) => void
  /** Today's date, like 2026-12-29 */
  today: string
  /** Asks the full-text index. Without it the lists on hand are searched. */
  onSearch?: (query: string) => Promise<SearchHitRecord[]>
  recentQueries?: string[]
  onRememberQuery?: (query: string) => void
  onOpenItem?: (view: 'tasks' | 'calendar', id: string) => void
  onToggleTask?: (taskId: string) => void
  onRetry?: () => void
}

export function SearchView({
  state = 'ready',
  initialQuery = '',
  notes = [],
  tasks = [],
  events = [],
  spaces = [],
  onOpenNote,
  today,
  onSearch,
  recentQueries = [],
  onRememberQuery,
  onOpenItem,
  onToggleTask,
  onRetry,
}: SearchViewProps) {
  const { Artwork, Icon } = useVisuals()
  const [query, setQuery] = useState(initialQuery)
  const [scope, setScope] = useState<SearchScope>('all')
  const [chosenSpace, setSpaceFilter] = useState<string>('all')
  const spaceFilter = spaces.some((s) => s.id === chosenSpace) ? chosenSpace : 'all'
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)

  const allTags = useMemo(() => {
    const set = new Set<string>()
    for (const note of notes) {
      if (!note.trashed) note.tags.forEach((t) => set.add(t))
    }
    return [...set].slice(0, 10)
  }, [notes])

  const [found, setFound] = useState<SearchHitRecord[] | null>(null)

  useEffect(() => {
    if (!query.trim() || !onSearch) return setFound(null)
    let live = true
    const timer = window.setTimeout(() => {
      onSearch(query).then((next) => live && setFound(next), () => live && setFound(null))
    }, 120)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [events, notes, onSearch, query, tasks])

  // Repeats of an event are one result
  const uniqueEvents = useMemo(
    () => [...new Set(events.map((e) => e.eventId))].map((id) => nearestEvent(events, id, today)!),
    [events, today],
  )

  const hits = useMemo<SearchHit[]>(() => {
    const results: SearchHit[] = []
    const ranks = found && new Map(found.map((h, i) => [`${h.kind}-${h.id}`, { rank: i, excerpt: h.excerpt }]))
    const matches = (key: string, body: string) => (ranks ? ranks.has(key) : matchesQuery(body, query))

    if (scope === 'all' || scope === 'notes') {
      for (const note of notes) {
        if (note.trashed) continue
        if (spaceFilter !== 'all' && note.spaceId !== spaceFilter) continue
        if (activeTag && !note.tags.includes(activeTag)) continue
        const body = `${note.title} ${note.excerpt} ${note.content} ${note.tags.join(' ')}`
        if (matches(`note-${note.id}`, body)) {
          results.push({
            id: `note-${note.id}`,
            kind: 'note',
            title: note.title,
            excerpt: ranks?.get(`note-${note.id}`)?.excerpt || note.excerpt,
            meta: `${note.updatedLabel} · ${note.readingMinutes} min read`,
            spaceId: note.spaceId,
            tags: note.tags,
            targetId: note.id,
          })
        }
      }
    }

    if (scope === 'all' || scope === 'tasks') {
      for (const task of tasks) {
        if (spaceFilter !== 'all' && task.spaceId !== spaceFilter) continue
        if (activeTag && !task.tags.includes(activeTag)) continue
        const body = `${task.title} ${task.linkedNoteTitle ?? ''} ${task.tags.join(' ')}`
        if (matches(`task-${task.id}`, body)) {
          results.push({
            id: `task-${task.id}`,
            kind: 'task',
            title: task.title,
            excerpt: task.linkedNoteTitle
              ? `Linked to [[${task.linkedNoteTitle}]]`
              : `Bucket: ${task.bucket}`,
            meta: task.dueLabel ?? task.bucket,
            spaceId: task.spaceId,
            tags: task.tags,
            targetId: task.id,
          })
        }
      }
    }

    if (scope === 'all' || scope === 'calendar') {
      for (const ev of uniqueEvents) {
        if (spaceFilter !== 'all' && ev.spaceId !== spaceFilter) continue
        if (activeTag) continue
        const body = `${ev.title} ${ev.notes ?? ''} ${ev.linkedNoteTitle ?? ''}`
        if (matches(`event-${ev.eventId}`, body)) {
          results.push({
            id: `event-${ev.eventId}`,
            kind: 'event',
            title: ev.title,
            excerpt: ev.notes ?? (ev.linkedNoteTitle ? `Linked: [[${ev.linkedNoteTitle}]]` : ev.category),
            meta: `${ev.date} · ${timeLabel(ev)}`,
            spaceId: ev.spaceId,
            tags: [],
            targetId: ev.eventId,
          })
        }
      }
    }

    if (ranks) results.sort((a, b) => (ranks.get(a.id)?.rank ?? 0) - (ranks.get(b.id)?.rank ?? 0))
    return results
  }, [activeTag, found, notes, query, scope, spaceFilter, tasks, uniqueEvents])

  const selectedHit = hits[selectedIndex] ?? hits[0] ?? null

  if (state !== 'ready') {
    return (
      <div className="rn-page">
        <EmptyState
          mode={state}
          indexTag={
            state === 'error'
              ? '// FTS5 INDEX ERROR'
              : state === 'loading'
                ? '// QUERYING FULL-TEXT INDEX'
                : '// VAULT INDEX EMPTY'
          }
          title={
            state === 'error'
              ? 'SQLite FTS5 search index unavailable'
              : 'Nothing indexed in local search yet'
          }
          description={
            state === 'error'
              ? 'Rebuild or retry reading the local full-text search table.'
              : 'Create notes, tasks, or calendar entries to search across your entire offline vault.'
          }
          artwork={<Artwork variant="empty" />}
          primaryAction={
            state === 'error' ? (
              <Button variant="primary" onClick={onRetry}>
                Rebuild & retry
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  const open = (hit: SearchHit) => {
    if (query.trim()) onRememberQuery?.(query.trim())
    if (hit.kind === 'note') onOpenNote?.(hit.targetId)
    else onOpenItem?.(hit.kind === 'task' ? 'tasks' : 'calendar', hit.targetId)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && hits.length > 0) {
      event.preventDefault()
      setSelectedIndex((prev) => (prev + 1) % hits.length)
    } else if (event.key === 'ArrowUp' && hits.length > 0) {
      event.preventDefault()
      setSelectedIndex((prev) => (prev - 1 + hits.length) % hits.length)
    } else if (event.key === 'Enter' && selectedHit) {
      event.preventDefault()
      open(selectedHit)
    }
  }

  const selectedNote =
    selectedHit?.kind === 'note'
      ? notes.find((n) => n.id === selectedHit.targetId)
      : null
  const selectedTask =
    selectedHit?.kind === 'task'
      ? tasks.find((t) => t.id === selectedHit.targetId)
      : null
  const selectedEvent =
    selectedHit?.kind === 'event'
      ? nearestEvent(events, selectedHit.targetId, today)
      : null

  return (
    <div className="rn-page rn-search-view">
      <header className="rn-view-header">
        <div>
          <span className="rn-eyebrow">
            // SQLITE FTS5 · TURKISH DIACRITIC NORMALIZATION (Ğ Ü Ş İ I Ö Ç)
          </span>
          <h1 className="rn-display-title">Search</h1>
        </div>
      </header>

      {/* Search Bar & Facets */}
      <div className="rn-search-box">
        <div className="rn-search-box__field">
          <Icon name="search" size={17} />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSelectedIndex(0)
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search notes, [[wiki links]], tasks, and schedule…"
            aria-label="Full-text vault search"
            className="rn-search-box__input"
            autoFocus
          />
          {query && (
            <button
              type="button"
              className="rn-link-btn"
              onClick={() => setQuery('')}
            >
              Clear
            </button>
          )}
        </div>

        <div className="rn-search-box__facets">
          <div className="rn-segmented" role="tablist" aria-label="Entity type">
            {(['all', 'notes', 'tasks', 'calendar'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={scope === tab}
                className={`rn-segmented__btn ${scope === tab ? 'is-active' : ''}`.trim()}
                onClick={() => {
                  setScope(tab)
                  setSelectedIndex(0)
                }}
              >
                {tab === 'all'
                  ? 'All'
                  : tab === 'notes'
                    ? 'Notes'
                    : tab === 'tasks'
                      ? 'Tasks'
                      : 'Calendar'}
              </button>
            ))}
          </div>

          <select
            value={spaceFilter}
            onChange={(e) => {
              setSpaceFilter(e.target.value)
              setSelectedIndex(0)
            }}
            aria-label="Filter by workspace"
            className="rn-select"
          >
            <option value="all">All workspaces</option>
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <div className="rn-search-box__suggestions" aria-label="Recent searches">
            {recentQueries.map((q) => (
              <button
                key={q}
                type="button"
                className={`rn-pill-toggle ${query === q ? 'is-active' : ''}`.trim()}
                onClick={() => {
                  setQuery(query === q ? '' : q)
                  setSelectedIndex(0)
                }}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {allTags.length > 0 && (
          <div className="rn-search-box__tags" aria-label="Filter by tag">
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`rn-tag-filter-btn ${activeTag === tag ? 'is-active' : ''}`.trim()}
                onClick={() => {
                  setActiveTag(activeTag === tag ? null : tag)
                  setSelectedIndex(0)
                }}
              >
                #{tag}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Results Split View */}
      {hits.length === 0 ? (
        <EmptyState
          compact
          mode="empty"
          indexTag="// NO FTS5 MATCHES"
          title={`No matches for “${query || activeTag || 'filter'}”`}
          description="Try broadening your workspace or tag filters. Turkish characters (ı/i, ş/s, ğ/g, ü/u, ö/o, ç/c) are matched automatically."
          artwork={<Artwork variant="empty" />}
          primaryAction={
            <Button
              variant="secondary"
              onClick={() => {
                setQuery('')
                setScope('all')
                setSpaceFilter('all')
                setActiveTag(null)
              }}
            >
              Reset search filters
            </Button>
          }
        />
      ) : (
        <div className="rn-search-results">
          <div className="rn-search-results__list" role="listbox" aria-label="Search results">
            <div className="rn-search-results__count">
              <span className="rn-eyebrow">{hits.length} MATCHING RECORDS</span>
            </div>

            {hits.map((hit, idx) => {
              const isSelected = selectedHit?.id === hit.id
              return (
                <button
                  key={hit.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`rn-search-hit ${isSelected ? 'is-selected' : ''}`.trim()}
                  onClick={() => setSelectedIndex(idx)}
                  onDoubleClick={() => open(hit)}
                >
                  <div className="rn-search-hit__top">
                    <span className={`rn-kind-pill rn-kind-pill--${hit.kind}`}>
                      {hit.kind}
                    </span>
                    <span className="rn-mono-note">{hit.meta}</span>
                  </div>
                  <strong className="rn-search-hit__title">{hit.title}</strong>
                  <p className="rn-search-hit__excerpt">{hit.excerpt}</p>
                </button>
              )
            })}
          </div>

          <aside className="rn-search-preview" aria-label="Result preview">
            {selectedNote && (
              <div className="rn-search-preview__card">
                <div className="rn-search-preview__head">
                  <span className="rn-eyebrow">// NOTE PREVIEW</span>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => open(selectedHit)}
                  >
                    Open in Editor
                  </Button>
                </div>
                <h2 className="rn-search-preview__title">{selectedNote.title}</h2>
                <div className="rn-search-preview__tags">
                  {selectedNote.tags.map((t) => (
                    <span key={t} className="rn-tag-inline">
                      #{t}
                    </span>
                  ))}
                </div>
                <pre className="rn-search-preview__body">{selectedNote.content}</pre>
              </div>
            )}

            {selectedTask && (
              <div className="rn-search-preview__card">
                <div className="rn-search-preview__head">
                  <span className="rn-eyebrow">// UNIFIED TASK RECORD</span>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => open(selectedHit)}
                  >
                    Open in Tasks
                  </Button>
                </div>
                <div className="rn-task-row">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={selectedTask.completed}
                    aria-label={`Toggle "${selectedTask.title}"`}
                    className={`rn-checkbox ${
                      selectedTask.completed ? 'is-checked' : ''
                    }`.trim()}
                    onClick={() => onToggleTask?.(selectedTask.id)}
                  >
                    {selectedTask.completed && <Icon name="check" size={11} />}
                  </button>
                  <h2 className="rn-search-preview__title">{selectedTask.title}</h2>
                </div>
                <p className="rn-search-preview__meta-line">
                  Bucket: <strong>{selectedTask.bucket}</strong> · Priority:{' '}
                  <strong>{selectedTask.priority}</strong>
                  {selectedTask.dueLabel ? ` · Due: ${selectedTask.dueLabel}` : ''}
                </p>
                {selectedTask.linkedNoteId && selectedTask.linkedNoteTitle && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenNote?.(selectedTask.linkedNoteId!)}
                  >
                    Open linked note [[{selectedTask.linkedNoteTitle}]]
                  </Button>
                )}
              </div>
            )}

            {selectedEvent && (
              <div className="rn-search-preview__card">
                <div className="rn-search-preview__head">
                  <span className="rn-eyebrow">// CALENDAR EVENT</span>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => open(selectedHit)}
                  >
                    Open in Calendar
                  </Button>
                </div>
                <h2 className="rn-search-preview__title">{selectedEvent.title}</h2>
                <p className="rn-search-preview__meta-line">
                  {selectedEvent.date} · {timeLabel(selectedEvent)} ({selectedEvent.timezone})
                </p>
                {selectedEvent.notes && <p>{selectedEvent.notes}</p>}
                {selectedEvent.linkedNoteId && selectedEvent.linkedNoteTitle && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenNote?.(selectedEvent.linkedNoteId!)}
                  >
                    Open linked note [[{selectedEvent.linkedNoteTitle}]]
                  </Button>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  )
}
