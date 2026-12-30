import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { longDate, weekNumber } from '../../domain/dates'
import type {
  CalendarEventItem,
  NoteDocument,
  Space,
  TaskItem,
  ViewId,
  ViewState,
} from '../../design/types'
import { useVisuals } from '../../components/layout/AppShell'
import { Button } from '../../components/primitives/Button'
import { EmptyState } from '../../components/primitives/EmptyState'

export interface TodayViewProps {
  state?: ViewState
  /** The day shown, like 2026-12-29 */
  today: string
  dailyNote?: NoteDocument
  notes?: NoteDocument[]
  tasks?: TaskItem[]
  events?: CalendarEventItem[]
  spaces?: Space[]
  /** The plans picked for this screen */
  plans?: ReactNode
  onOpenNote?: (noteId: string) => void
  onToggleTask?: (taskId: string) => void
  onDailyChange?: (content: string) => void
  onOpenDaily?: () => void
  onQuickCapture?: (entry: { text: string; asTask: boolean }) => void
  onNavigateView?: (view: ViewId) => void
  onPlanWithAI?: () => void
  onRetry?: () => void
}

const PRIORITY_SHORT: Record<TaskItem['priority'], string> = {
  urgent: 'P1',
  high: 'P2',
  medium: 'P3',
  low: 'P4',
  none: '—',
}

export function TodayView({
  state = 'ready',
  today,
  dailyNote,
  notes = [],
  tasks = [],
  events = [],
  spaces = [],
  plans,
  onOpenNote,
  onToggleTask,
  onDailyChange,
  onOpenDaily,
  onQuickCapture,
  onNavigateView,
  onPlanWithAI,
  onRetry,
}: TodayViewProps) {
  const { Artwork, Icon } = useVisuals()
  const [captureText, setCaptureText] = useState('')
  const [captureMode, setCaptureMode] = useState<'note' | 'task'>('note')
  const dailyDraft = dailyNote?.content ?? ''

  const overdueTasks = useMemo(
    () => tasks.filter((t) => !t.completed && t.overdue),
    [tasks],
  )

  const todayTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          (!t.completed && t.bucket === 'today' && !t.overdue) ||
          (t.completed && t.dueDate === today),
      ),
    [tasks, today],
  )

  const todaySchedule = useMemo(() => {
    const dayEvents = events
      .filter((e) => e.date === today)
      .map((e) => ({
        id: e.id,
        time: e.allDay ? 'All day' : e.startTime,
        endTime: e.allDay ? undefined : e.endTime,
        title: e.title,
        kind: 'event' as const,
        category: e.category,
        linkedNoteId: e.linkedNoteId,
        linkedNoteTitle: e.linkedNoteTitle,
        completed: false,
      }))

    const scheduledTasks = tasks
      .filter((t) => t.dueDate === today && t.scheduledTime)
      .map((t) => ({
        id: t.id,
        time: t.scheduledTime ?? '09:00',
        endTime: undefined,
        title: t.title,
        kind: 'task' as const,
        category: 'task' as const,
        linkedNoteId: t.linkedNoteId,
        linkedNoteTitle: t.linkedNoteTitle,
        completed: t.completed,
      }))

    return [...dayEvents, ...scheduledTasks].sort((a, b) =>
      a.time.replace('All day', '').localeCompare(b.time.replace('All day', '')),
    )
  }, [events, tasks, today])

  const recentNotes = useMemo(
    () => notes.filter((n) => !n.trashed).slice(0, 4),
    [notes],
  )

  if (state !== 'ready') {
    return (
      <div className="rn-page">
        <EmptyState
          mode={state}
          indexTag={
            state === 'error'
              ? '// DAILY VAULT READ ERROR'
              : state === 'loading'
                ? '// PREPARING TODAY WORKSPACE'
                : '// FRESH DAY'
          }
          title={
            state === 'error'
              ? 'Could not load today’s brief from SQLite'
              : 'Your day starts with a blank page'
          }
          description={
            state === 'error'
              ? 'Check local vault file permissions or retry reading today’s daily note, tasks, and schedule.'
              : 'Create today’s daily note, capture an open task, or ask a local CLI agent to structure your week.'
          }
          artwork={<Artwork variant="empty" />}
          primaryAction={
            state === 'error' ? (
              <Button variant="primary" onClick={onRetry}>
                Retry vault read
              </Button>
            ) : (
              <Button
                variant="primary"
                leadingIcon={<Icon name="plus" size={14} />}
                onClick={onOpenDaily}
              >
                Start daily note
              </Button>
            )
          }
          secondaryAction={
            state === 'empty' ? (
              <Button variant="outline" onClick={onPlanWithAI}>
                Plan day with AI
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  const handleCaptureSubmit = (event: FormEvent) => {
    event.preventDefault()
    const clean = captureText.trim()
    if (!clean) return
    onQuickCapture?.({ text: clean, asTask: captureMode === 'task' })
    if (captureMode === 'note') {
      onDailyChange?.(`${dailyDraft.trimEnd()}${dailyDraft.trim() ? '\n' : ''}- ${clean}`)
    }
    setCaptureText('')
  }

  const spaceNameOf = (spaceId: string) =>
    spaces.find((s) => s.id === spaceId)?.name ?? 'Personal'

  return (
    <div className="rn-page rn-today">
      {/* Editorial Display Header */}
      <header className="rn-today__header">
        <div className="rn-today__heading">
          <span className="rn-eyebrow">// DAILY BRIEF · WEEK {weekNumber(today)}</span>
          <div className="rn-today__title-row">
            <h1 className="rn-display-title">Today</h1>
            <span className="rn-today__date">{longDate(today)}</span>
          </div>
        </div>

        <div className="rn-today__actions">
          <Button
            variant="outline"
            size="sm"
            leadingIcon={<Icon name="notes" size={13} />}
            onClick={onOpenDaily}
          >
            Open daily note
          </Button>
          <Button
            variant="primary"
            size="sm"
            leadingIcon={<Icon name="ai" size={13} />}
            onClick={onPlanWithAI}
          >
            Plan day with AI
          </Button>
        </div>
      </header>

      {/* Panoramic Cobalt Engraving Plate Slot */}
      <section className="rn-today__plate" aria-label="Daily workspace artwork">
        <div className="rn-today__plate-art">
          <Artwork variant="today" className="rn-today__artwork" />
        </div>
        <div className="rn-today__plate-meta">
          <span>
            <strong>{overdueTasks.length + todayTasks.filter((t) => !t.completed).length}</strong>{' '}
            active tasks
          </span>
          <span className="rn-dot-sep" aria-hidden="true">·</span>
          <span>
            <strong>{todaySchedule.length}</strong> scheduled blocks
          </span>
          <span className="rn-dot-sep" aria-hidden="true">·</span>
          <span>
            <strong>{recentNotes.length}</strong> active notes
          </span>
          <span className="rn-today__plate-spacer" />
          <span className="rn-mono-note">DAILY OVERVIEW</span>
        </div>
      </section>

      {/* Two-Column Editorial Split (Writing & Tasks vs Schedule & Recent Notes) */}
      <div className="rn-today__grid">
        <div className="rn-today__primary">
          {/* Daily Note & Quick Capture */}
          <section className="rn-section" aria-labelledby="rn-today-daily-heading">
            <div className="rn-section__head">
              <div>
                <span className="rn-eyebrow">// DAILY NOTE</span>
                <h2 id="rn-today-daily-heading" className="rn-section__title">
                  {dailyNote?.title ?? today}
                </h2>
              </div>
              <button type="button" className="rn-link-btn" onClick={onOpenDaily}>
                Open in editor →
              </button>
            </div>

            <div className="rn-today__journal">
              <textarea
                value={dailyDraft}
                onChange={(e) => onDailyChange?.(e.target.value)}
                rows={3}
                placeholder="What is on your mind today?"
                aria-label="Daily note quick reflection"
                className="rn-today__journal-input"
              />
            </div>

            <form className="rn-quick-capture" onSubmit={handleCaptureSubmit}>
              <div className="rn-quick-capture__modes" role="radiogroup" aria-label="Capture type">
                <button
                  type="button"
                  role="radio"
                  aria-checked={captureMode === 'note'}
                  className={`rn-pill-toggle ${captureMode === 'note' ? 'is-active' : ''}`.trim()}
                  onClick={() => setCaptureMode('note')}
                >
                  Note
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={captureMode === 'task'}
                  className={`rn-pill-toggle ${captureMode === 'task' ? 'is-active' : ''}`.trim()}
                  onClick={() => setCaptureMode('task')}
                >
                  Task
                </button>
              </div>

              <input
                type="text"
                value={captureText}
                onChange={(e) => setCaptureText(e.target.value)}
                placeholder={
                  captureMode === 'task'
                    ? 'Add a task for today… (supports [[Wiki link]] & #tag)'
                    : 'Quick capture thought, quote, or [[Wiki link]]…'
                }
                aria-label="Quick capture input"
                className="rn-quick-capture__input"
              />

              <Button
                type="submit"
                size="sm"
                variant="secondary"
                disabled={!captureText.trim()}
              >
                Capture
              </Button>
            </form>
          </section>

          {/* Overdue Tasks */}
          {overdueTasks.length > 0 && (
            <section className="rn-section" aria-labelledby="rn-today-overdue-heading">
              <div className="rn-section__head">
                <div>
                  <span className="rn-eyebrow rn-eyebrow--alert">
                    // OVERDUE ({overdueTasks.length})
                  </span>
                  <h2 id="rn-today-overdue-heading" className="rn-section__title">
                    Overdue tasks
                  </h2>
                </div>
                <button
                  type="button"
                  className="rn-link-btn"
                  onClick={onPlanWithAI}
                >
                  Reschedule with AI
                </button>
              </div>

              <div className="rn-ledger">
                {overdueTasks.map((task) => (
                  <div key={task.id} className="rn-task-row is-overdue">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={task.completed}
                      aria-label={`Mark "${task.title}" completed`}
                      className={`rn-checkbox ${task.completed ? 'is-checked' : ''}`.trim()}
                      onClick={() => onToggleTask?.(task.id)}
                    >
                      {task.completed && <Icon name="check" size={11} />}
                    </button>

                    <div className="rn-task-row__body">
                      <span className="rn-task-row__title">{task.title}</span>
                      <div className="rn-task-row__meta">
                        <span className="rn-badge rn-badge--alert">
                          {task.dueLabel ?? 'Overdue'}
                        </span>
                        {task.linkedNoteId && task.linkedNoteTitle && (
                          <button
                            type="button"
                            className="rn-wikilink-pill"
                            onClick={() => onOpenNote?.(task.linkedNoteId!)}
                          >
                            [[{task.linkedNoteTitle}]]
                          </button>
                        )}
                      </div>
                    </div>

                    <span className="rn-priority-tag" data-priority={task.priority}>
                      {PRIORITY_SHORT[task.priority]}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Today's Tasks */}
          <section className="rn-section" aria-labelledby="rn-today-tasks-heading">
            <div className="rn-section__head">
              <div>
                <span className="rn-eyebrow">// TODAY’S TASKS</span>
                <h2 id="rn-today-tasks-heading" className="rn-section__title">
                  Today’s tasks
                </h2>
              </div>
              <button
                type="button"
                className="rn-link-btn"
                onClick={() => onNavigateView?.('tasks')}
              >
                All tasks →
              </button>
            </div>

            <div className="rn-ledger">
              {todayTasks.map((task) => (
                <div
                  key={task.id}
                  className={`rn-task-row ${task.completed ? 'is-completed' : ''}`.trim()}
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
                      {task.scheduledTime && (
                        <span className="rn-mono-note">{task.scheduledTime}</span>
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

                  <span className="rn-priority-tag" data-priority={task.priority}>
                    {PRIORITY_SHORT[task.priority]}
                  </span>
                </div>
              ))}

              {todayTasks.length === 0 && (
                <p className="rn-empty-inline">
                  No tasks scheduled for today yet. Use quick capture above or pull from Inbox.
                </p>
              )}
            </div>
          </section>
        </div>

        {/* Right Editorial Ledger: Schedule & Recent Notes */}
        <aside className="rn-today__aside" aria-label="Schedule and recent notes">
          <section className="rn-section" aria-labelledby="rn-today-schedule-heading">
            <div className="rn-section__head">
              <div>
                <span className="rn-eyebrow">// SCHEDULE</span>
                <h2 id="rn-today-schedule-heading" className="rn-section__title">
                  Timeline
                </h2>
              </div>
              <button
                type="button"
                className="rn-link-btn"
                onClick={() => onNavigateView?.('calendar')}
              >
                Calendar →
              </button>
            </div>

            <div className="rn-timeline">
              {todaySchedule.map((slot) => (
                <div
                  key={`${slot.kind}-${slot.id}`}
                  className={`rn-timeline__item rn-timeline__item--${slot.kind} ${
                    slot.completed ? 'is-completed' : ''
                  }`.trim()}
                >
                  <div className="rn-timeline__time">
                    <span>{slot.time}</span>
                    {slot.endTime && (
                      <span className="rn-timeline__end">{slot.endTime}</span>
                    )}
                  </div>

                  <div className="rn-timeline__content">
                    <div className="rn-timeline__title-row">
                      {slot.kind === 'task' && (
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={slot.completed}
                          aria-label={`Toggle scheduled task "${slot.title}"`}
                          className={`rn-checkbox rn-checkbox--sm ${
                            slot.completed ? 'is-checked' : ''
                          }`.trim()}
                          onClick={() => onToggleTask?.(slot.id)}
                        >
                          {slot.completed && <Icon name="check" size={10} />}
                        </button>
                      )}
                      <span className="rn-timeline__title">{slot.title}</span>
                    </div>

                    {slot.linkedNoteId && slot.linkedNoteTitle && (
                      <button
                        type="button"
                        className="rn-wikilink-pill"
                        onClick={() => onOpenNote?.(slot.linkedNoteId!)}
                      >
                        [[{slot.linkedNoteTitle}]]
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {todaySchedule.length === 0 && (
                <p className="rn-empty-inline">Nothing is scheduled for today.</p>
              )}
            </div>
          </section>

          {plans}

          <section className="rn-section" aria-labelledby="rn-today-recent-heading">
            <div className="rn-section__head">
              <div>
                <span className="rn-eyebrow">// RECENTLY EDITED</span>
                <h2 id="rn-today-recent-heading" className="rn-section__title">
                  Active notes
                </h2>
              </div>
              <button
                type="button"
                className="rn-link-btn"
                onClick={() => onNavigateView?.('notes')}
              >
                Vault →
              </button>
            </div>

            <div className="rn-recent-list">
              {recentNotes.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  className="rn-recent-item"
                  onClick={() => onOpenNote?.(note.id)}
                >
                  <div className="rn-recent-item__top">
                    <span className="rn-recent-item__space">
                      {spaceNameOf(note.spaceId)}
                    </span>
                    <span className="rn-recent-item__time">{note.updatedLabel}</span>
                  </div>
                  <strong className="rn-recent-item__title">{note.title}</strong>
                  <span className="rn-recent-item__excerpt">{note.excerpt}</span>
                </button>
              ))}
              {recentNotes.length === 0 && (
                <p className="rn-empty-inline">Notes you write show up here.</p>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}
