import { dayLabel, daysBetween } from '../../../domain/dates'
import { hours, sum, takesPlace, topicProgress } from '../logic'
import { Check, Empty, Meter, Section, Stat } from '../shared'
import type { AcademicProps } from './AcademicView'

export const countdown = (date: string, today: string) => {
  const left = daysBetween(today, date)
  return left === 0 ? 'Today' : left === 1 ? 'Tomorrow' : `${left} days`
}

export function AcademicOverview({ plan, data, today, tasks, onOpenTask, onToggleTask, go }: AcademicProps) {
  const course = (id: string) => data.courses.find((c) => c.id === id)
  const exams = data.exams.filter((e) => e.date >= today).slice(0, 5)
  const lessons = data.slots.filter((s) => takesPlace(s, today))
  const ids = new Set(data.courses.flatMap((c) => c.taskIds))
  const due = tasks.filter((t) => ids.has(t.id) && !t.completed).sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'))
  const studied = sum(data.sessions.filter((s) => s.date === today), (s) => s.duration)
  if (!data.courses.length) {
    return (
      <Empty>
        Start with your courses.{' '}
        <button type="button" className="rn-link-btn" onClick={() => go('courses')}>
          Add a course →
        </button>
      </Empty>
    )
  }
  return (
    <>
      <div className="rn-plan-stats">
        <Stat label="Next exam" value={exams[0] ? countdown(exams[0].date, today) : '—'}>
          {exams[0] && <span className="rn-mono-note">{exams[0].title}</span>}
        </Stat>
        <Stat label="Studied today" value={studied} unit="min" target={plan.settings.dailyMinutes as number | null} />
        <Stat label="Open assignments" value={due.length} />
        <Stat label="Missing topics" value={data.topics.filter((t) => !t.completed).length} />
      </div>
      <div className="rn-plan-columns">
        <div>
          <Section title="Today’s programme">
            <div>
              {lessons.map((s) => (
                <div key={s.id} className="rn-plan-line" data-color={course(s.courseId)?.color ?? undefined}>
                  <span className="rn-mono-note">
                    {s.startTime}–{s.endTime}
                  </span>
                  <span className="rn-plan-dot" />
                  <span className="rn-plan-grow">{course(s.courseId)?.name}</span>
                  <span className="rn-badge">{s.kind === 'study' ? 'Study' : 'Class'}</span>
                  {s.kind === 'study' && (
                    <button type="button" className="rn-link-btn" onClick={() => go('study', s.courseId)}>
                      Start
                    </button>
                  )}
                </div>
              ))}
              {!lessons.length && <Empty>No class or study session today.</Empty>}
            </div>
          </Section>
          <Section title="Assignments">
            <div>
              {due.slice(0, 8).map((t) => (
                <div key={t.id} className="rn-plan-line">
                  <Check checked={false} label={`Done: ${t.title}`} onChange={() => onToggleTask(t.id)} />
                  <button type="button" className="rn-link-btn rn-plan-grow" onClick={() => onOpenTask(t.id)}>
                    {t.title}
                  </button>
                  <span className={t.overdue ? 'rn-badge rn-badge--alert' : 'rn-mono-note'}>{t.dueLabel ?? 'No date'}</span>
                </div>
              ))}
              {!due.length && <Empty>No open assignments. Add them to a course.</Empty>}
            </div>
          </Section>
        </div>
        <div>
          <Section title="Upcoming exams">
            <div>
              {exams.map((e) => (
                <div key={e.id} className="rn-plan-line">
                  <span className="rn-plan-grow">
                    {e.title}
                    <br />
                    <span className="rn-mono-note">
                      {course(e.courseId)?.name} · {dayLabel(e.date, today)} {e.time}
                    </span>
                  </span>
                  <strong>{countdown(e.date, today)}</strong>
                </div>
              ))}
              {!exams.length && <Empty>No exam ahead.</Empty>}
            </div>
          </Section>
          <Section title="Courses">
            <div>
              {data.courses.map((c) => {
                const done = topicProgress(data.topics.filter((t) => t.courseId === c.id))
                return (
                  <div key={c.id} className="rn-plan-line" data-color={c.color ?? undefined}>
                    <span className="rn-plan-dot" />
                    <button type="button" className="rn-link-btn rn-plan-grow" onClick={() => go('courses', c.id)}>
                      {c.name}
                    </button>
                    <span style={{ width: 80 }}>{done !== null && <Meter value={done} label={`${done}% of the topics`} />}</span>
                    <span className="rn-mono-note">{done === null ? hours(sum(data.sessions.filter((s) => s.courseId === c.id), (s) => s.duration)) : `${done}%`}</span>
                  </div>
                )
              })}
            </div>
          </Section>
        </div>
      </div>
    </>
  )
}
