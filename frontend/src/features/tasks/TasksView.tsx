import { useLayoutEffect, useMemo, useState, type FormEvent } from 'react'
import type {
  NoteDocument,
  Space,
  TaskBucket,
  TaskItem,
  TaskPriority,
  ViewState,
} from '../../design/types'
import { useVisuals } from '../../components/layout/AppShell'
import { Button } from '../../components/primitives/Button'
import { Dialog } from '../../components/primitives/Dialog'
import { EmptyState } from '../../components/primitives/EmptyState'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '../../components/primitives/Menu'

const BUCKETS: { id: TaskBucket; label: string; index: string }[] = [
  { id: 'inbox', label: 'Inbox', index: '01' },
  { id: 'today', label: 'Today', index: '02' },
  { id: 'upcoming', label: 'Upcoming', index: '03' },
  { id: 'completed', label: 'Completed', index: '04' },
]

const PRIORITIES: { id: TaskPriority; code: string; label: string }[] = [
  { id: 'urgent', code: 'P1', label: 'Urgent' },
  { id: 'high', code: 'P2', label: 'High' },
  { id: 'medium', code: 'P3', label: 'Medium' },
  { id: 'low', code: 'P4', label: 'Low' },
  { id: 'none', code: '—', label: 'No priority' },
]

export interface TasksViewProps {
  target?: { id: string } | null
  /** Today's date, like 2026-12-29 */
  today: string
  state?: ViewState
  tasks?: TaskItem[]
  notes?: NoteDocument[]
  spaces?: Space[]
  initialBucket?: TaskBucket
  onToggleTask?: (taskId: string) => void
  onCreateTask?: (draft: {
    title: string
    bucket: TaskBucket
    priority: TaskPriority
    dueDate: string | null
    scheduledTime?: string
    linkedNoteId?: string
  }) => void
  onUpdateTask?: (taskId: string, patch: Partial<TaskItem>) => void
  onDeleteTask?: (taskId: string) => void
  onOpenNote?: (noteId: string) => void
  onOpenCalendar?: (date?: string) => void
  onRetry?: () => void
}

export function TasksView({
  target,
  today,
  state = 'ready',
  tasks = [],
  notes = [],
  spaces = [],
  initialBucket = 'today',
  onToggleTask,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  onOpenNote,
  onOpenCalendar,
  onRetry,
}: TasksViewProps) {
  const { Artwork, Icon } = useVisuals()
  const [activeBucket, setActiveBucket] = useState<TaskBucket>(initialBucket)
  const [chosenSpaceId, setSelectedSpaceId] = useState<string>('all')
  const selectedSpaceId = spaces.some((s) => s.id === chosenSpaceId) ? chosenSpaceId : 'all'
  const [newTitle, setNewTitle] = useState('')
  const [newPriority, setNewPriority] = useState<TaskPriority>('medium')
  const [newDueDate, setNewDueDate] = useState<string>(
    initialBucket === 'today' ? today : '',
  )
  const [newTime, setNewTime] = useState<string>('')
  const [newLinkedNoteId, setNewLinkedNoteId] = useState<string>('')
  const [editing, setEditing] = useState<TaskItem | null>(null)

  const counts = useMemo(() => {
    return {
      inbox: tasks.filter((t) => !t.completed && t.bucket === 'inbox').length,
      today: tasks.filter((t) => !t.completed && t.bucket === 'today').length,
      upcoming: tasks.filter((t) => !t.completed && t.bucket === 'upcoming').length,
      completed: tasks.filter((t) => t.completed || t.bucket === 'completed').length,
    }
  }, [tasks])

  const visibleTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (selectedSpaceId !== 'all' && task.spaceId !== selectedSpaceId) {
        return false
      }
      if (activeBucket === 'completed') {
        return task.completed || task.bucket === 'completed'
      }
      return !task.completed && task.bucket === activeBucket
    })
  }, [activeBucket, selectedSpaceId, tasks])

  useLayoutEffect(() => {
    if (!target) return
    const item = tasks.find(entry => entry.id === target.id)
    if (!item) return
    setSelectedSpaceId('all')
    setActiveBucket(item.completed ? 'completed' : item.bucket)
    const frame = requestAnimationFrame(() => {
      const row = document.getElementById('task-' + item.id)
      row?.scrollIntoView({ block: 'center' })
      row?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [target])

  if (state !== 'ready') {
    return (
      <div className="rn-page">
        <EmptyState
          mode={state}
          indexTag={
            state === 'error'
              ? '// TASK LEDGER ERROR'
              : state === 'loading'
                ? '// QUERYING UNIFIED TASKS'
                : '// ZERO OPEN TASKS'
          }
          title={
            state === 'error'
              ? 'Could not read task records'
              : 'Your task ledger is clear'
          }
          description={
            state === 'error'
              ? 'Unified task sync between Markdown notes, SQLite, and Calendar failed to load.'
              : 'Capture tasks directly here or type `- [ ]` inside any Markdown note—both share a single record.'
          }
          artwork={<Artwork variant="empty" />}
          primaryAction={
            state === 'error' ? (
              <Button variant="primary" onClick={onRetry}>
                Retry
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  const handleAddSubmit = (event: FormEvent) => {
    event.preventDefault()
    const clean = newTitle.trim()
    if (!clean) return
    const targetBucket: TaskBucket =
      activeBucket === 'completed' ? 'inbox' : activeBucket
    onCreateTask?.({
      title: clean,
      bucket: targetBucket,
      priority: newPriority,
      dueDate: newDueDate || null,
      scheduledTime: newTime || undefined,
      linkedNoteId: newLinkedNoteId || undefined,
    })
    setNewTitle('')
    setNewTime('')
  }

  const priorityCode = (p: TaskPriority) =>
    PRIORITIES.find((x) => x.id === p)?.code ?? '—'

  return (
    <div className="rn-page rn-tasks-view">
      {/* Header */}
      <header className="rn-view-header">
        <div>
          <span className="rn-eyebrow">
            // UNIFIED TASK ENGINE · SHARED WITH NOTES & CALENDAR
          </span>
          <h1 className="rn-display-title">Tasks</h1>
        </div>

        <div className="rn-view-header__controls">
          <div className="rn-segmented" role="group" aria-label="Filter by space">
            <button
              type="button"
              className={`rn-segmented__btn ${selectedSpaceId === 'all' ? 'is-active' : ''}`.trim()}
              onClick={() => setSelectedSpaceId('all')}
            >
              All spaces
            </button>
            {spaces.map((space) => (
              <button
                key={space.id}
                type="button"
                className={`rn-segmented__btn ${
                  selectedSpaceId === space.id ? 'is-active' : ''
                }`.trim()}
                onClick={() => setSelectedSpaceId(space.id)}
              >
                {space.name}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Bucket Navigation Tabs */}
      <div className="rn-bucket-tabs" role="tablist" aria-label="Task buckets">
        {BUCKETS.map((bucket) => {
          const isActive = activeBucket === bucket.id
          return (
            <button
              key={bucket.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`rn-bucket-tab ${isActive ? 'is-active' : ''}`.trim()}
              onClick={() => {
                setActiveBucket(bucket.id)
                if (bucket.id === 'today') setNewDueDate(today)
                else if (bucket.id !== 'completed') setNewDueDate('')
              }}
            >
              <span className="rn-bucket-tab__index">{bucket.index}</span>
              <span className="rn-bucket-tab__label">{bucket.label}</span>
              <span className="rn-bucket-tab__count">{counts[bucket.id]}</span>
            </button>
          )
        })}
      </div>

      {/* Quick Task Composer */}
      <form className="rn-task-composer" onSubmit={handleAddSubmit}>
        <div className="rn-task-composer__main">
          <span className="rn-checkbox" aria-hidden="true" />
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder={`Add task to ${
              activeBucket === 'completed' ? 'Inbox' : activeBucket
            }…`}
            aria-label="New task title"
            className="rn-task-composer__input"
          />
        </div>

        <div className="rn-task-composer__controls">
          <select
            value={newPriority}
            onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
            aria-label="Task priority"
            className="rn-select"
          >
            {PRIORITIES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.label}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={newDueDate}
            onChange={(e) => setNewDueDate(e.target.value)}
            aria-label="Due date"
            className="rn-select"
          />

          <input
            type="time"
            value={newTime}
            onChange={(e) => setNewTime(e.target.value)}
            aria-label="Scheduled time"
            className="rn-select"
          />

          <select
            value={newLinkedNoteId}
            onChange={(e) => setNewLinkedNoteId(e.target.value)}
            aria-label="Link to note"
            className="rn-select rn-select--wide"
          >
            <option value="">Link [[Note]] (optional)</option>
            {notes
              .filter((n) => !n.trashed)
              .map((n) => (
                <option key={n.id} value={n.id}>
                  [[{n.title}]]
                </option>
              ))}
          </select>

          <Button
            type="submit"
            size="sm"
            variant="primary"
            disabled={!newTitle.trim()}
            leadingIcon={<Icon name="plus" size={13} />}
          >
            Add
          </Button>
        </div>
      </form>

      {/* Task Ledger */}
      {visibleTasks.length === 0 ? (
        <EmptyState
          compact
          mode="empty"
          indexTag={`// ${activeBucket.toUpperCase()} CLEAR`}
          title={`No tasks in ${activeBucket}`}
          description={
            activeBucket === 'inbox'
              ? 'Unscheduled thoughts and action items land here before you assign a date.'
              : activeBucket === 'today'
                ? 'Everything committed for today is complete. Pull items from Inbox or Upcoming.'
                : 'No tasks match the current bucket and workspace filter.'
          }
          artwork={<Artwork variant="empty" />}
        />
      ) : (
        <section className="rn-ledger rn-ledger--spacious" aria-label={`${activeBucket} tasks`}>
          {visibleTasks.map((task) => (
            <div
              key={task.id}
              id={`task-${task.id}`} tabIndex={-1}
              className={`rn-task-row ${task.completed ? 'is-completed' : ''} ${
                task.overdue && !task.completed ? 'is-overdue' : ''
              }`.trim()}
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={task.completed}
                aria-label={`Toggle "${task.title}"`}
                className={`rn-checkbox ${task.completed ? 'is-checked' : ''}`.trim()}
                onClick={() => onToggleTask?.(task.id)}
              >
                {task.completed && <Icon name="check" size={11} />}
              </button>

              <div className="rn-task-row__body">
                <span className="rn-task-row__title">{task.title}</span>
                <div className="rn-task-row__meta">
                  {task.overdue && !task.completed && (
                    <span className="rn-badge rn-badge--alert">OVERDUE</span>
                  )}

                  {task.dueLabel && (
                    <button
                      type="button"
                      className="rn-task-date-btn"
                      title="Open in Calendar"
                      onClick={() => onOpenCalendar?.(task.dueDate ?? undefined)}
                    >
                      <Icon name="calendar" size={11} />
                      <span>{task.dueLabel}</span>
                    </button>
                  )}

                  {task.linkedNoteId && task.linkedNoteTitle && (
                    <button
                      type="button"
                      className="rn-wikilink-pill"
                      onClick={() => onOpenNote?.(task.linkedNoteId!)}
                    >
                      [[{task.linkedNoteTitle}]]
                    </button>
                  )}

                  {task.tags.map((tag) => (
                    <span key={tag} className="rn-tag-inline">
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>

              <div className="rn-task-row__trailing">
                <span className="rn-priority-tag" data-priority={task.priority}>
                  {priorityCode(task.priority)}
                </span>

                <Menu
                  label={`Actions for ${task.title}`}
                  align="end"
                  width={210}
                  triggerClassName="rn-icon-btn rn-icon-btn--sm rn-icon-btn--ghost"
                  trigger={<Icon name="more" size={14} />}
                >
                  {(close) => (
                    <>
                      <MenuItem
                        title="Edit task…"
                        onSelect={() => {
                          close()
                          setEditing(task)
                        }}
                      />
                      <MenuSeparator />
                      <MenuLabel>Move Bucket</MenuLabel>
                      {BUCKETS.filter((b) => b.id !== 'completed').map((b) => (
                        <MenuItem
                          key={b.id}
                          title={`Move to ${b.label}`}
                          selected={task.bucket === b.id && !task.completed}
                          onSelect={() => {
                            onUpdateTask?.(task.id, {
                              bucket: b.id,
                              completed: false,
                            })
                            close()
                          }}
                        />
                      ))}
                      <MenuSeparator />
                      <MenuLabel>Priority</MenuLabel>
                      {PRIORITIES.map((p) => (
                        <MenuItem
                          key={p.id}
                          title={`${p.code} · ${p.label}`}
                          selected={task.priority === p.id}
                          onSelect={() => {
                            onUpdateTask?.(task.id, { priority: p.id })
                            close()
                          }}
                        />
                      ))}
                      <MenuSeparator />
                      {task.inNote ? (
                        <MenuItem
                          title="Open in note"
                          onSelect={() => {
                            close()
                            if (task.linkedNoteId) onOpenNote?.(task.linkedNoteId)
                          }}
                        />
                      ) : (
                        <MenuItem
                          title="Delete task"
                          danger
                          onSelect={() => {
                            close()
                            onDeleteTask?.(task.id)
                          }}
                        />
                      )}
                    </>
                  )}
                </Menu>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Edit Task Dialog */}
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title="Edit Task"
        subtitle={
          editing?.inNote
            ? 'The text of this task is a line in its note. Change it there.'
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" form="rn-task-form" variant="primary">
              Save task
            </Button>
          </>
        }
      >
        {editing && (
          <form
            id="rn-task-form"
            className="rn-form-grid"
            onSubmit={(e) => {
              e.preventDefault()
              const { id, title, dueDate, scheduledTime, durationMinutes, priority, linkedNoteId, inNote } = editing
              onUpdateTask?.(id, {
                dueDate,
                scheduledTime,
                durationMinutes,
                priority,
                ...(inNote ? {} : { title, linkedNoteId }),
              })
              setEditing(null)
            }}
          >
            <label className="rn-field">
              <span>Task</span>
              <input
                type="text"
                value={editing.title}
                readOnly={editing.inNote}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                className="rn-input"
                required
              />
            </label>
            <div className="rn-field-row">
              <label className="rn-field">
                <span>Due date</span>
                <input
                  type="date"
                  value={editing.dueDate ?? ''}
                  onChange={(e) => setEditing({ ...editing, dueDate: e.target.value || null })}
                  className="rn-input"
                />
              </label>
              <label className="rn-field">
                <span>Time</span>
                <input
                  type="time"
                  value={editing.scheduledTime ?? ''}
                  onChange={(e) => setEditing({ ...editing, scheduledTime: e.target.value || undefined })}
                  className="rn-input"
                />
              </label>
              <label className="rn-field">
                <span>Minutes</span>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  step={5}
                  value={editing.durationMinutes ?? ''}
                  onChange={(e) => setEditing({ ...editing, durationMinutes: Number(e.target.value) || undefined })}
                  className="rn-input"
                />
              </label>
            </div>
            <div className="rn-field-row">
              <label className="rn-field">
                <span>Priority</span>
                <select
                  value={editing.priority}
                  onChange={(e) => setEditing({ ...editing, priority: e.target.value as TaskPriority })}
                  className="rn-select"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {p.label}
                    </option>
                  ))}
                </select>
              </label>
              {!editing.inNote && (
                <label className="rn-field">
                  <span>Linked note</span>
                  <select
                    value={editing.linkedNoteId ?? ''}
                    onChange={(e) => setEditing({ ...editing, linkedNoteId: e.target.value || undefined })}
                    className="rn-select"
                  >
                    <option value="">None</option>
                    {notes
                      .filter((n) => !n.trashed)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.title}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            </div>
          </form>
        )}
      </Dialog>
    </div>
  )
}
