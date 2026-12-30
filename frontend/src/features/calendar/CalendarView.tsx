import { useLayoutEffect, useMemo, useState, type FormEvent } from 'react'
import type { EventInput, EventRecord } from '../../api/contracts'
import { addDays, addMonths, daysBetween, monday, monthTitle, timezoneOptions, weekdayShort } from '../../domain/dates'
import { nearestEvent, timeLabel } from '../../domain/views'
import type {
  CalendarEventItem,
  CalendarRangeMode,
  NoteDocument,
  TaskItem,
  ViewState,
} from '../../design/types'
import { useVisuals } from '../../components/layout/AppShell'
import { Button } from '../../components/primitives/Button'
import { Dialog } from '../../components/primitives/Dialog'
import { EmptyState } from '../../components/primitives/EmptyState'

/** The dates of the month with the weeks around it filled up, Monday first */
function monthCells(date: string): string[] {
  const first = monday(date.slice(0, 8) + '01')
  const next = addMonths(date.slice(0, 8) + '01', 1)
  const weeks = Math.ceil(daysBetween(first, next) / 7)
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i))
}

/** 08:00 to 18:00, longer when something is planned earlier or later */
function hoursOf(times: string[]): string[] {
  const hours = times.map((t) => Number(t.slice(0, 2)))
  const from = Math.min(8, ...hours)
  const to = Math.max(18, ...hours)
  return Array.from({ length: to - from + 1 }, (_, i) => `${String(from + i).padStart(2, '0')}:00`)
}

export interface CalendarViewProps {
  target?: { id: string } | null
  /** Today's date, like 2026-12-29 */
  today: string
  state?: ViewState
  events?: CalendarEventItem[]
  tasks?: TaskItem[]
  notes?: NoteDocument[]
  initialMode?: CalendarRangeMode
  /** Events as they are stored, for editing */
  records?: EventRecord[]
  initialDate?: string
  timezone?: string
  onTimezoneChange?: (tz: string) => void
  onSaveEvent?: (event: Omit<EventInput, 'id' | 'spaceId'> & { id?: string }) => void
  onDeleteEvent?: (eventId: string) => void
  onToggleTask?: (taskId: string) => void
  onOpenNote?: (noteId: string) => void
  onOpenPlan?: (planId: string) => void
  onImportICS?: () => void
  onExportICS?: () => void
  onRetry?: () => void
}

export function CalendarView({
  target,
  today,
  state = 'ready',
  events = [],
  tasks = [],
  notes = [],
  initialMode = 'week',
  records = [],
  initialDate = today,
  timezone = 'Europe/Istanbul',
  onTimezoneChange,
  onSaveEvent,
  onDeleteEvent,
  onToggleTask,
  onOpenNote,
  onOpenPlan,
  onImportICS,
  onExportICS,
  onRetry,
}: CalendarViewProps) {
  const { Artwork, Icon } = useVisuals()
  const [rangeMode, setRangeMode] = useState<CalendarRangeMode>(initialMode)
  const [selectedDate, setSelectedDate] = useState(initialDate)
  const [dialogOpen, setDialogOpen] = useState(false)

  // Event form fields
  const [editing, setEditing] = useState<EventRecord | null>(null)
  const [draftTitle, setDraftTitle] = useState('')
  const [draftDate, setDraftDate] = useState(today)
  const [draftEndDate, setDraftEndDate] = useState(today)
  const [draftAllDay, setDraftAllDay] = useState(false)
  const [draftTimezone, setDraftTimezone] = useState(timezone)
  const [draftLocation, setDraftLocation] = useState('')
  const [draftNotes, setDraftNotes] = useState('')
  const [draftStart, setDraftStart] = useState('10:00')
  const [draftEnd, setDraftEnd] = useState('11:00')
  const [draftCategory, setDraftCategory] =
    useState<CalendarEventItem['category']>('meeting')
  const [draftNoteId, setDraftNoteId] = useState('')

  const selectedDayEvents = useMemo(
    () =>
      events
        .filter((e) => e.date === selectedDate)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [events, selectedDate],
  )

  const selectedDayTasks = useMemo(
    () => tasks.filter((t) => t.dueDate === selectedDate),
    [selectedDate, tasks],
  )

  const week = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(monday(selectedDate), i)),
    [selectedDate],
  )

  const step = (direction: 1 | -1) =>
    setSelectedDate(
      rangeMode === 'month'
        ? addMonths(selectedDate, direction)
        : addDays(selectedDate, direction * (rangeMode === 'week' ? 7 : 1)),
    )

  const openDialog = (event?: CalendarEventItem) => {
    const record = event ? (records.find((r) => r.id === event.eventId) ?? null) : null
    if (event && !record) return
    setEditing(record)
    setDraftTitle(record?.title ?? '')
    setDraftDate(record?.startDate ?? selectedDate)
    setDraftEndDate(record?.endDate ?? selectedDate)
    setDraftStart(record && !record.allDay ? record.startTime : '10:00')
    setDraftEnd(record && !record.allDay ? record.endTime : '11:00')
    setDraftAllDay(record?.allDay ?? false)
    setDraftTimezone(record?.timezone ?? timezone)
    setDraftCategory(record?.category ?? 'meeting')
    setDraftNoteId(record?.noteId ?? '')
    setDraftLocation(record?.location ?? '')
    setDraftNotes(record?.notes ?? '')
    setDialogOpen(true)
  }

  useLayoutEffect(() => {
    if (!target) return
    const item = nearestEvent(events, target.id, today)
    if (!item) return
    setSelectedDate(item.date)
    const frame = requestAnimationFrame(() => {
      const row = document.getElementById('event-' + item.id)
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
              ? '// CALENDAR ENGINE ERROR'
              : state === 'loading'
                ? '// LOADING UNIFIED SCHEDULE'
                : '// OPEN SCHEDULE'
          }
          title={
            state === 'error'
              ? 'Failed to load calendar events and scheduled tasks'
              : 'No events scheduled yet'
          }
          description={
            state === 'error'
              ? 'Could not read local calendar records or timezone metadata.'
              : 'Create an event, import an .ics calendar file, or assign a date to any task.'
          }
          artwork={<Artwork variant="empty" />}
          primaryAction={
            state === 'error' ? (
              <Button variant="primary" onClick={onRetry}>
                Retry
              </Button>
            ) : (
              <Button
                variant="primary"
                leadingIcon={<Icon name="plus" size={14} />}
                onClick={() => openDialog()}
              >
                New event
              </Button>
            )
          }
          secondaryAction={
            state === 'empty' ? (
              <Button variant="outline" onClick={onImportICS}>
                Import .ics
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  const endsTooEarly =
    !draftAllDay && `${draftEndDate}T${draftEnd}` <= `${draftDate}T${draftStart}`

  const hours = hoursOf([
    ...selectedDayEvents.filter((e) => !e.allDay).map((e) => e.startTime),
    ...selectedDayTasks.flatMap((t) => t.scheduledTime ?? []),
  ])

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault()
    const clean = draftTitle.trim()
    if (!clean || endsTooEarly) return
    onSaveEvent?.({
      id: editing?.id,
      title: clean,
      category: draftCategory,
      allDay: draftAllDay,
      startDate: draftDate,
      startTime: draftAllDay ? '00:00' : draftStart,
      endDate: draftEndDate < draftDate ? draftDate : draftEndDate,
      endTime: draftAllDay ? '00:00' : draftEnd,
      timezone: draftTimezone,
      noteId: draftNoteId || null,
      location: draftLocation.trim() || null,
      notes: draftNotes.trim() || null,
    })
    setDraftTitle('')
    setDialogOpen(false)
  }

  return (
    <div className="rn-page rn-calendar-view">
      {/* Header */}
      <header className="rn-view-header">
        <div>
          <span className="rn-eyebrow">
            // {monthTitle(selectedDate).toUpperCase()} · EVENTS & TASKS UNIFIED
          </span>
          <div className="rn-calendar-view__title-line">
            <h1 className="rn-display-title">Calendar</h1>
          </div>
        </div>

        <div className="rn-view-header__controls">
          <div className="rn-segmented" role="group" aria-label="Move in time">
            <button
              type="button"
              className="rn-segmented__btn"
              aria-label={`Previous ${rangeMode}`}
              onClick={() => step(-1)}
            >
              <Icon name="chevron-left" size={12} />
            </button>
            <button
              type="button"
              className="rn-segmented__btn"
              onClick={() => setSelectedDate(today)}
            >
              Today
            </button>
            <button
              type="button"
              className="rn-segmented__btn"
              aria-label={`Next ${rangeMode}`}
              onClick={() => step(1)}
            >
              <Icon name="chevron-right" size={12} />
            </button>
          </div>

          <div className="rn-segmented" role="tablist" aria-label="Calendar range">
            {(['day', 'week', 'month'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={rangeMode === mode}
                className={`rn-segmented__btn ${rangeMode === mode ? 'is-active' : ''}`.trim()}
                onClick={() => setRangeMode(mode)}
              >
                {mode === 'day' ? 'Day' : mode === 'week' ? 'Week' : 'Month'}
              </button>
            ))}
          </div>

          <select
            value={timezone}
            onChange={(e) => onTimezoneChange?.(e.target.value)}
            aria-label="Timezone"
            className="rn-select"
          >
            {timezoneOptions(timezone).map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>

          <Button
            size="sm"
            variant="outline"
            leadingIcon={<Icon name="upload" size={13} />}
            onClick={onImportICS}
          >
            Import .ics
          </Button>

          <Button
            size="sm"
            variant="outline"
            leadingIcon={<Icon name="download" size={13} />}
            onClick={onExportICS}
          >
            Export .ics
          </Button>

          <Button
            size="sm"
            variant="primary"
            leadingIcon={<Icon name="plus" size={13} />}
            onClick={() => openDialog()}
          >
            New event
          </Button>
        </div>
      </header>

      {/* Main Calendar Layout: Grid + Day Inspector */}
      <div className="rn-calendar-layout">
        <div className="rn-calendar-stage">
          {rangeMode === 'week' && (
            <div className="rn-week-grid" role="grid" aria-label="Weekly schedule">
              {week.map((date) => {
                const colEvents = events
                  .filter((e) => e.date === date)
                  .sort((a, b) => a.startTime.localeCompare(b.startTime))
                const colTasks = tasks.filter((t) => t.dueDate === date)
                const isSelected = selectedDate === date

                return (
                  <div
                    key={date}
                    role="gridcell"
                    className={`rn-week-col ${date === today ? 'is-today' : ''} ${
                      isSelected ? 'is-selected' : ''
                    }`.trim()}
                  >
                    <button
                      type="button"
                      className="rn-week-col__head"
                      onClick={() => setSelectedDate(date)}
                    >
                      <span className="rn-week-col__day">{weekdayShort(date)}</span>
                      <span className="rn-week-col__num">{date.slice(8)}</span>
                    </button>

                    <div className="rn-week-col__body">
                      {colEvents.map((ev) => (
                        <div
                          key={ev.id}
                          className={`rn-cal-card rn-cal-card--${ev.category}`}
                          onClick={() => setSelectedDate(date)}
                          onDoubleClick={() => openDialog(ev)}
                        >
                          <span className="rn-cal-card__time">{timeLabel(ev)}</span>
                          <strong className="rn-cal-card__title">{ev.title}</strong>
                          {ev.linkedNoteId && ev.linkedNoteTitle && (
                            <button
                              type="button"
                              className="rn-wikilink-pill"
                              onClick={(e) => {
                                e.stopPropagation()
                                onOpenNote?.(ev.linkedNoteId!)
                              }}
                            >
                              [[{ev.linkedNoteTitle}]]
                            </button>
                          )}
                        </div>
                      ))}

                      {colTasks.map((task) => (
                        <div
                          key={task.id}
                          className={`rn-cal-card rn-cal-card--task ${
                            task.completed ? 'is-completed' : ''
                          }`.trim()}
                        >
                          <div className="rn-cal-card__task-row">
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={task.completed}
                              aria-label={`Toggle "${task.title}"`}
                              className={`rn-checkbox rn-checkbox--sm ${
                                task.completed ? 'is-checked' : ''
                              }`.trim()}
                              onClick={() => onToggleTask?.(task.id)}
                            >
                              {task.completed && <Icon name="check" size={10} />}
                            </button>
                            <span className="rn-cal-card__time">
                              {task.scheduledTime ?? 'Task'}
                            </span>
                          </div>
                          <span className="rn-cal-card__title">{task.title}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {rangeMode === 'day' && (
            <div className="rn-day-schedule" aria-label={`Schedule for ${selectedDate}`}>
              <div className="rn-day-schedule__bar">
                <div className="rn-day-switcher">
                  {week.map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={`rn-pill-toggle ${
                        selectedDate === d ? 'is-active' : ''
                      }`.trim()}
                      onClick={() => setSelectedDate(d)}
                    >
                      {weekdayShort(d)} {d.slice(8)}
                    </button>
                  ))}
                </div>
                <span className="rn-mono-note">{timezone}</span>
              </div>

              <div className="rn-hour-ledger">
                {hours.map((hour, row) => {
                  const prefix = hour.slice(0, 2)
                  // What has no time of its own stands at the top
                  const matchingEvents = selectedDayEvents.filter((e) =>
                    e.allDay ? row === 0 : e.startTime.startsWith(prefix),
                  )
                  const matchingTasks = selectedDayTasks.filter((t) =>
                    t.scheduledTime ? t.scheduledTime.startsWith(prefix) : row === 0,
                  )
                  return (
                    <div key={hour} className="rn-hour-row">
                      <span className="rn-hour-row__time">{hour}</span>
                      <div className="rn-hour-row__slot">
                        {matchingEvents.map((ev) => (
                          <div
                            key={ev.id}
                            className={`rn-cal-card rn-cal-card--${ev.category}`}
                            onDoubleClick={() => openDialog(ev)}
                          >
                            <div className="rn-cal-card__inline">
                              <span className="rn-cal-card__time">{timeLabel(ev)}</span>
                              <strong className="rn-cal-card__title">{ev.title}</strong>
                              {ev.linkedNoteId && ev.linkedNoteTitle && (
                                <button
                                  type="button"
                                  className="rn-wikilink-pill"
                                  onClick={() => onOpenNote?.(ev.linkedNoteId!)}
                                >
                                  [[{ev.linkedNoteTitle}]]
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                        {matchingTasks.map((task) => (
                          <div
                            key={task.id}
                            className={`rn-cal-card rn-cal-card--task ${
                              task.completed ? 'is-completed' : ''
                            }`.trim()}
                          >
                            <div className="rn-cal-card__inline">
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={task.completed}
                                aria-label={`Toggle "${task.title}"`}
                                className={`rn-checkbox rn-checkbox--sm ${
                                  task.completed ? 'is-checked' : ''
                                }`.trim()}
                                onClick={() => onToggleTask?.(task.id)}
                              >
                                {task.completed && <Icon name="check" size={10} />}
                              </button>
                              <span className="rn-cal-card__title">{task.title}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {rangeMode === 'month' && (
            <div className="rn-month-grid" role="grid" aria-label={monthTitle(selectedDate)}>
              {['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map((d) => (
                <div key={d} className="rn-month-grid__weekday">
                  {d}
                </div>
              ))}
              {monthCells(selectedDate).map((date) => {
                const cellEvents = events.filter((e) => e.date === date)
                const cellTasks = tasks.filter((t) => t.dueDate === date)
                const isSelected = selectedDate === date
                return (
                  <button
                    key={date}
                    type="button"
                    className={`rn-month-cell ${date.slice(0, 7) !== selectedDate.slice(0, 7) ? 'is-muted' : ''} ${
                      date === today ? 'is-today' : ''
                    } ${isSelected ? 'is-selected' : ''}`.trim()}
                    onClick={() => setSelectedDate(date)}
                  >
                    <span className="rn-month-cell__num">{date.slice(8)}</span>
                    <div className="rn-month-cell__items">
                      {cellEvents.slice(0, 2).map((ev) => (
                        <span key={ev.id} className="rn-month-pill rn-month-pill--event">
                          {ev.allDay ? '' : ev.startTime} {ev.title}
                        </span>
                      ))}
                      {cellTasks.slice(0, 2).map((t) => (
                        <span key={t.id} className="rn-month-pill rn-month-pill--task">
                          {t.completed ? '✓' : '□'} {t.title}
                        </span>
                      ))}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Selected Day Agenda & Note Link Inspector */}
        <aside className="rn-calendar-inspector" aria-label="Selected day details">
          <span className="rn-eyebrow">// AGENDA · {selectedDate}</span>
          <h2 className="rn-section__title">
            {selectedDayEvents.length} events · {selectedDayTasks.length} tasks
          </h2>

          <div className="rn-calendar-inspector__list">
            {selectedDayEvents.map((ev) => (
              <div key={ev.id} id={`event-${ev.id}`} tabIndex={-1} className="rn-agenda-card">
                <span className="rn-mono-note">
                  {timeLabel(ev)} · {ev.timezone}
                  {ev.repeats ? ' · Repeats' : ''}
                </span>
                <strong>{ev.title}</strong>
                {ev.location && <p>{ev.location}</p>}
                {ev.notes && <p>{ev.notes}</p>}
                {ev.linkedNoteId && ev.linkedNoteTitle && (
                  <button
                    type="button"
                    className="rn-wikilink-pill"
                    onClick={() => onOpenNote?.(ev.linkedNoteId!)}
                  >
                    [[{ev.linkedNoteTitle}]]
                  </button>
                )}
                <button type="button" className="rn-link-btn" onClick={() => (ev.planId ? onOpenPlan?.(ev.planId) : openDialog(ev))}>
                  {ev.planId ? 'Open plan' : 'Edit event'}
                </button>
              </div>
            ))}

            {selectedDayTasks.map((task) => (
              <div
                key={task.id}
                className={`rn-agenda-card ${task.completed ? 'is-completed' : ''}`.trim()}
              >
                <div className="rn-cal-card__task-row">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={task.completed}
                    aria-label={`Toggle "${task.title}"`}
                    className={`rn-checkbox rn-checkbox--sm ${
                      task.completed ? 'is-checked' : ''
                    }`.trim()}
                    onClick={() => onToggleTask?.(task.id)}
                  >
                    {task.completed && <Icon name="check" size={10} />}
                  </button>
                  <span className="rn-mono-note">
                    {task.scheduledTime ?? 'Due task'}
                  </span>
                </div>
                <strong>{task.title}</strong>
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
            ))}

            {selectedDayEvents.length === 0 && selectedDayTasks.length === 0 && (
              <p className="rn-empty-inline">
                Open day. Click “New event” to block focus time or link a meeting note.
              </p>
            )}
          </div>
        </aside>
      </div>

      {/* Create Event Dialog */}
      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? 'Edit Calendar Event' : 'New Calendar Event'}
        subtitle={
          editing?.rrule
            ? 'This event repeats. Changes apply to all of its dates.'
            : 'Events live locally in SQLite and can link directly to any Markdown note.'
        }
        footer={
          <>
            {editing && (
              <Button
                variant="danger"
                onClick={() => {
                  onDeleteEvent?.(editing.id)
                  setDialogOpen(false)
                }}
              >
                Delete event
              </Button>
            )}
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!draftTitle.trim() || endsTooEarly}
              onClick={handleCreateSubmit}
            >
              Save event
            </Button>
          </>
        }
      >
        <form className="rn-form-grid" onSubmit={handleCreateSubmit}>
          <label className="rn-field">
            <span>Event title</span>
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder="Design review, deep work block…"
              className="rn-input"
              required
            />
          </label>

          <div className="rn-field-row">
            <label className="rn-field">
              <span>Starts</span>
              <input
                type="date"
                value={draftDate}
                onChange={(e) => {
                  if (!e.target.value) return
                  // The length of the event stays the same
                  setDraftEndDate(addDays(e.target.value, Math.max(0, daysBetween(draftDate, draftEndDate))))
                  setDraftDate(e.target.value)
                }}
                className="rn-input"
              />
            </label>
            {!draftAllDay && (
              <label className="rn-field">
                <span>Start time</span>
                <input
                  type="time"
                  value={draftStart}
                  onChange={(e) => e.target.value && setDraftStart(e.target.value)}
                  className="rn-input"
                />
              </label>
            )}
            <label className="rn-field">
              <span>Ends</span>
              <input
                type="date"
                value={draftEndDate}
                min={draftDate}
                onChange={(e) => e.target.value && setDraftEndDate(e.target.value)}
                className="rn-input"
              />
            </label>
            {!draftAllDay && (
              <label className="rn-field">
                <span>End time</span>
                <input
                  type="time"
                  value={draftEnd}
                  onChange={(e) => e.target.value && setDraftEnd(e.target.value)}
                  className="rn-input"
                />
              </label>
            )}
          </div>

          <div className="rn-field-row">
            <label className="rn-field">
              <span>Length</span>
              <select
                value={draftAllDay ? 'day' : 'time'}
                onChange={(e) => setDraftAllDay(e.target.value === 'day')}
                className="rn-select"
              >
                <option value="time">Set times</option>
                <option value="day">All day</option>
              </select>
            </label>
            <label className="rn-field">
              <span>Timezone</span>
              <select
                value={draftTimezone}
                onChange={(e) => setDraftTimezone(e.target.value)}
                className="rn-select"
              >
                {timezoneOptions(timezone, draftTimezone).map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="rn-field-row">
            <label className="rn-field">
              <span>Category</span>
              <select
                value={draftCategory}
                onChange={(e) =>
                  setDraftCategory(e.target.value as CalendarEventItem['category'])
                }
                className="rn-select"
              >
                <option value="meeting">Meeting</option>
                <option value="deep-work">Deep work</option>
                <option value="personal">Personal</option>
                <option value="deadline">Deadline</option>
              </select>
            </label>

            <label className="rn-field">
              <span>Linked note</span>
              <select
                value={draftNoteId}
                onChange={(e) => setDraftNoteId(e.target.value)}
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
          </div>

          <label className="rn-field">
            <span>Location</span>
            <input
              type="text"
              value={draftLocation}
              onChange={(e) => setDraftLocation(e.target.value)}
              className="rn-input"
            />
          </label>

          <label className="rn-field">
            <span>Details</span>
            <textarea
              value={draftNotes}
              onChange={(e) => setDraftNotes(e.target.value)}
              rows={2}
              className="rn-input"
            />
          </label>
          {endsTooEarly && <p className="rn-mono-note">The event has to end after it starts.</p>}
        </form>
      </Dialog>
    </div>
  )
}
