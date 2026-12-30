import { useState } from 'react'
import { Button } from '../../../components/primitives/Button'
import { Dialog } from '../../../components/primitives/Dialog'
import { addDays, weekNumber } from '../../../domain/dates'
import * as vault from '../../../stores/vault'
import { WEEKDAYS, takesPlace, weekOf, weekdayOf } from '../logic'
import type { CourseSlot } from '../records'
import { DateInput } from '../roadmap/DateInput'
import { Empty, IconAction, Section } from '../shared'
import type { AcademicProps } from './AcademicView'

export function AcademicSchedule({ data, today }: AcademicProps) {
  const [day, setDay] = useState(today)
  const [editing, setEditing] = useState<CourseSlot | null>(null)
  const week = weekOf(day)
  const course = (id: string) => data.courses.find((c) => c.id === id)
  const patch = (fields: Partial<CourseSlot>) => setEditing((s) => s && { ...s, ...fields })
  const add = (date: string) =>
    setEditing({ id: crypto.randomUUID(), courseId: data.courses[0].id, kind: 'class', weekday: weekdayOf(date), startTime: '09:00', endTime: '10:00', recurrence: 'weekly', startDate: week[0], endDate: null })
  const problem = editing && (editing.endTime <= editing.startTime ? 'It has to end after it starts.' : editing.endDate && editing.endDate < editing.startDate ? 'The last day is before the first.' : null)

  if (!data.courses.length) return <Empty>Add a course first. Lessons and study sessions belong to one.</Empty>
  return (
    <Section
      title={`Week ${weekNumber(day)}`}
      action={
        <div className="rn-plan-bar">
          <IconAction icon="chevron-left" label="Week before" onClick={() => setDay(addDays(day, -7))} />
          <button type="button" className="rn-link-btn" onClick={() => setDay(today)}>
            This week
          </button>
          <IconAction icon="chevron-right" label="Week after" onClick={() => setDay(addDays(day, 7))} />
        </div>
      }
    >
      <div className="rn-plan-week">
        {week.map((date, i) => (
          <div key={date} className={`rn-plan-day ${date === today ? 'is-today' : ''}`.trim()}>
            <span className="rn-mono-note">
              {WEEKDAYS[i]} {Number(date.slice(8))}
            </span>
            {data.slots
              .filter((s) => takesPlace(s, date))
              .map((s) => (
                <button key={s.id} type="button" className="rn-plan-block" data-color={course(s.courseId)?.color ?? undefined} onClick={() => setEditing(s)}>
                  {course(s.courseId)?.name}
                  <span>
                    {s.startTime}–{s.endTime}
                    {s.kind === 'study' && ' · Study'}
                  </span>
                </button>
              ))}
            {data.exams
              .filter((e) => e.date === date)
              .map((e) => (
                <div key={e.id} className="rn-plan-block" data-color="red" style={{ cursor: 'default' }}>
                  {e.title}
                  <span>Exam {e.time}</span>
                </div>
              ))}
            <button type="button" className="rn-link-btn" aria-label={`Add on ${date}`} onClick={() => add(date)}>
              + Add
            </button>
          </div>
        ))}
      </div>
      <Empty>Lessons, study sessions and exams are in the calendar too.</Empty>

      {editing && (
        <Dialog
          open
          onClose={() => setEditing(null)}
          title={data.slots.some((s) => s.id === editing.id) ? 'Edit lesson' : 'New lesson'}
          maxWidth={480}
          footer={
            <>
              {data.slots.some((s) => s.id === editing.id) && (
                <Button
                  variant="danger"
                  onClick={() => {
                    void vault.deleteRecords([{ table: 'course_schedule', id: editing.id }])
                    setEditing(null)
                  }}
                >
                  Delete all of them
                </Button>
              )}
              <Button variant="ghost" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" form="rn-slot-form" variant="primary" disabled={!!problem}>
                Save
              </Button>
            </>
          }
        >
          <form
            id="rn-slot-form"
            className="rn-form-grid"
            onSubmit={(e) => {
              e.preventDefault()
              if (problem) return
              vault.putRecord('course_schedule', editing)
              setEditing(null)
            }}
          >
            <div className="rn-plan-fields">
              <label className="rn-field">
                Course
                <select className="rn-select" value={editing.courseId} onChange={(e) => patch({ courseId: e.target.value })}>
                  {data.courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="rn-field">
                Kind
                <select className="rn-select" value={editing.kind} onChange={(e) => patch({ kind: e.target.value as CourseSlot['kind'] })}>
                  <option value="class">Class</option>
                  <option value="study">Study session</option>
                </select>
              </label>
            </div>
            <div className="rn-plan-fields">
              <label className="rn-field">
                Day
                <select className="rn-select" value={editing.weekday} onChange={(e) => patch({ weekday: Number(e.target.value) })}>
                  {WEEKDAYS.map((name, i) => (
                    <option key={name} value={i + 1}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="rn-field">
                From
                <input type="time" required className="rn-input" value={editing.startTime} onChange={(e) => patch({ startTime: e.target.value })} />
              </label>
              <label className="rn-field">
                To
                <input type="time" required className="rn-input" value={editing.endTime} onChange={(e) => patch({ endTime: e.target.value })} />
              </label>
            </div>
            <div className="rn-plan-fields">
              <label className="rn-field">
                Repeats
                <select className="rn-select" value={editing.recurrence} onChange={(e) => patch({ recurrence: e.target.value as CourseSlot['recurrence'] })}>
                  <option value="weekly">Every week</option>
                  <option value="biweekly">Every two weeks</option>
                </select>
              </label>
              <label className="rn-field">
                First week
                <DateInput className="rn-input" value={editing.startDate} onCommit={(d) => d && patch({ startDate: d })} />
              </label>
              <label className="rn-field">
                Last day
                <DateInput className="rn-input" value={editing.endDate} onCommit={(endDate) => patch({ endDate })} />
              </label>
            </div>
            {problem && <span className="rn-sync-error">{problem}</span>}
          </form>
        </Dialog>
      )}
    </Section>
  )
}
