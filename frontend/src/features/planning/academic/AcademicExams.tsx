import { useState } from 'react'
import { dayLabel } from '../../../domain/dates'
import * as vault from '../../../stores/vault'
import type { Exam } from '../records'
import { DateInput } from '../roadmap/DateInput'
import { AddLine, Empty, Section } from '../shared'
import { countdown } from './AcademicOverview'
import type { AcademicProps } from './AcademicView'

const REMINDERS: [number, string][] = [
  [0, 'On the day'],
  [1, '1 day before'],
  [3, '3 days before'],
  [7, '1 week before'],
  [14, '2 weeks before'],
]

export function AcademicExams({ data, today, courseId, onConfirm }: AcademicProps) {
  const [chosen, setChosen] = useState(courseId)
  const [open, setOpen] = useState<string | null>(null)
  if (!data.courses.length) return <Empty>Add a course first. Exams belong to one.</Empty>
  const course = data.courses.find((c) => c.id === chosen) ?? data.courses[0]
  const patch = (e: Exam, fields: Partial<Exam>) => vault.patchRecord('exams', e.id, fields)

  const row = (e: Exam) => (
    <div key={e.id} className="rn-goal">
      <div className="rn-plan-line" style={{ borderBottom: 0 }}>
        <button type="button" className="rn-goal__name rn-plan-grow" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>
          {e.title}
        </button>
        <span className="rn-mono-note">
          {data.courses.find((c) => c.id === e.courseId)?.name} · {dayLabel(e.date, today)} {e.time}
        </span>
        <span className="rn-badge">{e.date >= today ? countdown(e.date, today) : e.result || 'No result yet'}</span>
      </div>
      {open === e.id && (
        <div className="rn-goal__details">
          <div className="rn-plan-fields">
            <label className="rn-field">
              Name
              <input className="rn-input rn-input--sm" value={e.title} onChange={(x) => patch(e, { title: x.target.value })} />
            </label>
            <label className="rn-field">
              Course
              <select className="rn-select" value={e.courseId} onChange={(x) => patch(e, { courseId: x.target.value })}>
                {data.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="rn-field">
              Day
              <DateInput className="rn-input rn-input--sm" value={e.date} onCommit={(date) => date && patch(e, { date })} />
            </label>
            <label className="rn-field">
              Time
              <input type="time" className="rn-input rn-input--sm" value={e.time ?? ''} onChange={(x) => patch(e, { time: x.target.value || null })} />
            </label>
            <label className="rn-field">
              Reminder
              <select className="rn-select" value={e.reminder ?? ''} onChange={(x) => patch(e, { reminder: x.target.value === '' ? null : Number(x.target.value) })}>
                <option value="">None</option>
                {REMINDERS.map(([days, name]) => (
                  <option key={days} value={days}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="rn-field">
              Result
              <input className="rn-input rn-input--sm" value={e.result} onChange={(x) => patch(e, { result: x.target.value })} />
            </label>
          </div>
          <textarea className="rn-plan-text" value={e.topics} onChange={(x) => patch(e, { topics: x.target.value })} placeholder="Topics of the exam" aria-label="Topics of the exam" />
          <div>
            <button
              type="button"
              className="rn-link-btn"
              onClick={() => onConfirm({ title: 'Delete this exam?', detail: `“${e.title}” and its reminder are deleted. This cannot be undone.`, action: 'Delete exam', onConfirm: () => void vault.deleteRecords([{ table: 'exams', id: e.id }]) })}
            >
              Delete exam
            </button>
          </div>
        </div>
      )}
    </div>
  )

  const past = data.exams.filter((e) => e.date < today).reverse()
  const ahead = data.exams.filter((e) => e.date >= today)
  return (
    <>
      <Section
        title="Upcoming exams"
        action={
          <select className="rn-select" aria-label="Course of a new exam" value={course.id} onChange={(e) => setChosen(e.target.value)}>
            {data.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        }
      >
        <AddLine
          placeholder={`Add an exam for ${course.name}`}
          onAdd={(title) => {
            const made: Exam = { id: crypto.randomUUID(), courseId: course.id, title, date: today, time: null, topics: '', result: '', reminder: 3 }
            vault.putRecord('exams', made)
            // The day comes next
            setOpen(made.id)
          }}
        />
        <div>
          {ahead.map(row)}
          {!ahead.length && <Empty>No exam ahead.</Empty>}
        </div>
      </Section>
      {past.length > 0 && (
        <Section title="Past exams">
          <div>{past.map(row)}</div>
        </Section>
      )}
    </>
  )
}
