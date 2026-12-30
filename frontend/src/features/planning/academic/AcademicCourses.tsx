import { useMemo, useState } from 'react'
import { Button } from '../../../components/primitives/Button'
import { useVisuals } from '../../../components/layout/AppShell'
import { LOOKS } from '../../../domain/looks'
import * as vault from '../../../stores/vault'
import { topicProgress } from '../logic'
import type { Course } from '../records'
import { DateInput } from '../roadmap/DateInput'
import { AddLine, Check, ColorPicker, Empty, IconAction, Links, Meter, Section } from '../shared'
import type { AcademicProps } from './AcademicView'

export function AcademicCourses({ plan, data, notes, tasks, courseId, setCourse, onOpenNote, onOpenTask, onToggleTask, onConfirm }: AcademicProps) {
  const { Icon } = useVisuals()
  const [due, setDue] = useState<string | null>(null)
  const live = useMemo(() => notes.filter((n) => !n.trashed), [notes])
  const c = data.courses.find((x) => x.id === courseId)
  const patch = (fields: Partial<Course>) => c && vault.patchRecord('courses', c.id, fields)
  const topics = data.topics.filter((t) => t.courseId === c?.id)
  const terms = [...new Set(data.courses.map((x) => x.term))].sort((a, b) => b.localeCompare(a))
  const addAssignment = async (title: string) => {
    if (!c) return
    const id = await vault.createTask({ spaceId: plan.spaceId, noteId: null, title, priority: 'none', dueDate: due, dueTime: null, durationMinutes: null })
    const now = vault.useVault.getState().records.courses.find((x) => x.id === c.id)
    if (id && now) vault.patchRecord('courses', c.id, { taskIds: [...now.taskIds, id] })
  }

  return (
    <div className="rn-plan-columns" style={{ gridTemplateColumns: c ? undefined : 'minmax(0, 1fr)' }}>
      <div>
        {terms.map((term) => (
          <Section key={term} title={term || 'Courses'}>
            <div>
              {data.courses
                .filter((x) => x.term === term)
                .map((x) => {
                  const done = topicProgress(data.topics.filter((t) => t.courseId === x.id))
                  return (
                    <div key={x.id} className="rn-plan-line" data-color={x.color ?? undefined}>
                      <span className="rn-plan-dot" />
                      {x.icon && <Icon name={x.icon} size={14} />}
                      <button type="button" className="rn-goal__name rn-plan-grow" aria-pressed={x.id === c?.id} onClick={() => setCourse(x.id === c?.id ? null : x.id)}>
                        {x.name}
                      </button>
                      {x.grade && <span className="rn-badge">{x.grade}</span>}
                      <span style={{ width: 90 }}>{done !== null && <Meter value={done} label={`${done}% of the topics`} />}</span>
                      <span className="rn-mono-note">{done === null ? 'No topics' : `${done}%`}</span>
                    </div>
                  )
                })}
            </div>
          </Section>
        ))}
        {!data.courses.length && <Empty>Add your courses. Topics, exams and lessons belong to them.</Empty>}
        <AddLine
          placeholder="Name of a course"
          label="Add course"
          onAdd={(name) => {
            const made: Course = { id: crypto.randomUUID(), planId: plan.id, name, term: c?.term ?? terms[0] ?? '', grade: '', color: null, icon: null, noteIds: [], taskIds: [] }
            vault.putRecord('courses', made)
            setCourse(made.id)
          }}
        />
      </div>

      {c && (
        <div>
          <Section title={c.name}>
            <div className="rn-plan-fields">
              <label className="rn-field">
                Name
                <input className="rn-input rn-input--sm" value={c.name} onChange={(e) => patch({ name: e.target.value })} />
              </label>
              <label className="rn-field">
                Term
                <input className="rn-input rn-input--sm" value={c.term} onChange={(e) => patch({ term: e.target.value })} placeholder="Fall 2026" />
              </label>
              <label className="rn-field">
                Grade
                <input className="rn-input rn-input--sm" value={c.grade} onChange={(e) => patch({ grade: e.target.value })} />
              </label>
              <label className="rn-field">
                Icon
                <select className="rn-select" value={c.icon ?? ''} onChange={(e) => patch({ icon: e.target.value || null })}>
                  <option value="">None</option>
                  {LOOKS.map((l) => (
                    <option key={l.icon} value={l.icon}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <ColorPicker value={c.color} onChange={(color) => patch({ color })} />
          </Section>
          <Section title="Topics">
            <div>
              {topics.map((t) => (
                <div key={t.id} className="rn-plan-line">
                  <Check small checked={t.completed} label={`Learned: ${t.title}`} onChange={() => vault.putRecord('course_topics', { ...t, completed: !t.completed })} />
                  <input className="rn-input rn-input--sm rn-plan-grow" aria-label="Topic" value={t.title} onChange={(e) => vault.putRecord('course_topics', { ...t, title: e.target.value })} />
                  <IconAction icon="trash" label={`Delete “${t.title}”`} onClick={() => void vault.deleteRecords([{ table: 'course_topics', id: t.id }])} />
                </div>
              ))}
            </div>
            <AddLine placeholder="Add a topic" onAdd={(title) => vault.putRecord('course_topics', { id: crypto.randomUUID(), courseId: c.id, title, completed: false, position: (topics.at(-1)?.position ?? 0) + 1 })} />
          </Section>
          <Section title="Assignments">
            <Links kind="task" ids={c.taskIds} items={tasks} onChange={(taskIds) => patch({ taskIds })} onOpen={onOpenTask} onToggle={onToggleTask} />
            <label className="rn-field">
              Due
              <DateInput className="rn-input rn-input--sm" value={due} onCommit={setDue} />
            </label>
            <AddLine placeholder="Add an assignment" onAdd={(title) => void addAssignment(title)} />
          </Section>
          <Section title="Notes">
            <Links kind="note" ids={c.noteIds} items={live} onChange={(noteIds) => patch({ noteIds })} onOpen={onOpenNote}>
              <button
                type="button"
                className="rn-link-btn"
                onClick={() => {
                  const id = vault.createNote({ spaceId: plan.spaceId, title: `${c.name} — notes` })
                  patch({ noteIds: [...c.noteIds, id] })
                  onOpenNote(id)
                }}
              >
                New note for this course
              </button>
            </Links>
          </Section>
          <div>
            <Button
              size="sm"
              variant="danger"
              onClick={() =>
                onConfirm({
                  title: 'Delete this course?',
                  detail: `“${c.name}”, its topics, lessons, exams and study times are deleted. Linked notes and assignments stay. This cannot be undone.`,
                  action: 'Delete course',
                  onConfirm: () => void vault.deleteRecords([{ table: 'courses', id: c.id }]),
                })
              }
            >
              Delete course
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
