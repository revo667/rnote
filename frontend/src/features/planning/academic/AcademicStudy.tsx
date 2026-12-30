import { useEffect, useState } from 'react'
import { Button } from '../../../components/primitives/Button'
import { dayLabel } from '../../../domain/dates'
import * as vault from '../../../stores/vault'
import { WEEKDAYS, hours, sum, weekOf } from '../logic'
import { Chart, Check, Empty, IconAction, NumberField, Section, Stat } from '../shared'
import type { AcademicProps } from './AcademicView'
import { startTimer, stopTimer, type StudyTimer } from './timer'

function Clock({ timer }: { timer: StudyTimer }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(tick)
  }, [])
  const left = Math.max(0, Math.ceil((timer.startedAt + timer.minutes * 60_000 - now) / 1000))
  return (
    <span className="rn-timer" role="timer">
      {String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}
    </span>
  )
}

export function AcademicStudy({ plan, data, today, courseId }: AcademicProps) {
  const timer = vault.useVault((s) => s.settings.studyTimer as StudyTimer | null | undefined)
  const [chosen, setChosen] = useState(courseId)
  if (!data.courses.length) return <Empty>Add a course first. Study time belongs to one.</Empty>
  const course = data.courses.find((c) => c.id === chosen) ?? data.courses[0]
  const settings = plan.settings as { dailyMinutes?: number | null; focus?: number | null; rest?: number | null }
  const [focus, rest] = [settings.focus || 25, settings.rest || 5]
  const save = (fields: typeof settings) => vault.patchRecord('plans', plan.id, { settings: { ...settings, ...fields } })
  const week = weekOf(today)
  const running = timer && vault.useVault.getState().records.courses.find((c) => c.id === timer.courseId)
  const missing = data.topics.filter((t) => !t.completed)
  const time = (id: string, from = '') => sum(data.sessions.filter((s) => s.courseId === id && s.date >= from), (s) => s.duration)

  return (
    <>
      <div className="rn-plan-columns">
        <div>
          <Section title={timer ? (timer.rest ? 'Break' : `Focus: ${running?.name ?? 'Course'}`) : 'Focus timer'}>
            {timer ? (
              <>
                <Clock timer={timer} />
                <div>
                  <Button variant="outline" onClick={stopTimer}>
                    {timer.rest ? 'End break' : 'Stop and write down'}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="rn-plan-fields">
                  <label className="rn-field">
                    Course
                    <select className="rn-select" value={course.id} onChange={(e) => setChosen(e.target.value)}>
                      {data.courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="rn-field">
                    Focus (min)
                    <NumberField whole value={focus} onCommit={(n) => save({ focus: n && Math.min(n, 240) })} />
                  </label>
                  <label className="rn-field">
                    Break (min)
                    <NumberField whole value={rest} onCommit={(n) => save({ rest: n && Math.min(n, 120) })} />
                  </label>
                </div>
                <div className="rn-plan-bar">
                  <Button variant="primary" onClick={() => startTimer({ courseId: course.id, minutes: focus, rest: false })}>
                    Start focus
                  </Button>
                  <Button variant="outline" onClick={() => startTimer({ courseId: course.id, minutes: rest, rest: true })}>
                    Start break
                  </Button>
                </div>
              </>
            )}
          </Section>
          <Chart title="Study time this week" kind="bar" unit="min" target={settings.dailyMinutes} points={week.map((d, i) => ({ label: WEEKDAYS[i], value: sum(data.sessions.filter((s) => s.date === d), (s) => s.duration) }))} />
          <Section title="Sessions">
            <div>
              {data.sessions.slice(0, 12).map((s) => (
                <div key={s.id} className="rn-plan-line">
                  <span className="rn-plan-grow">{data.courses.find((c) => c.id === s.courseId)?.name}</span>
                  <span className="rn-mono-note">
                    {dayLabel(s.date, today)} · {s.duration} min
                  </span>
                  <IconAction icon="trash" label="Delete session" onClick={() => void vault.deleteRecords([{ table: 'study_sessions', id: s.id }])} />
                </div>
              ))}
              {!data.sessions.length && <Empty>Focus time is written down here when the timer ends.</Empty>}
            </div>
          </Section>
        </div>
        <div>
          <Section title="Daily goal">
            <Stat label="Today" value={sum(data.sessions.filter((s) => s.date === today), (s) => s.duration)} unit="min" target={settings.dailyMinutes} />
            <label className="rn-field">
              Minutes a day
              <NumberField whole value={settings.dailyMinutes ?? null} onCommit={(dailyMinutes) => save({ dailyMinutes })} />
            </label>
          </Section>
          <Section title="Time per course">
            <div>
              {data.courses.map((c) => (
                <div key={c.id} className="rn-plan-line" data-color={c.color ?? undefined}>
                  <span className="rn-plan-dot" />
                  <span className="rn-plan-grow">{c.name}</span>
                  <span className="rn-mono-note">
                    {hours(time(c.id, week[0]))} this week · {hours(time(c.id))} in all
                  </span>
                </div>
              ))}
            </div>
          </Section>
          <Section title="Missing topics">
            <div>
              {missing.map((t) => (
                <div key={t.id} className="rn-plan-line">
                  <Check small checked={false} label={`Learned: ${t.title}`} onChange={() => vault.putRecord('course_topics', { ...t, completed: true })} />
                  <span className="rn-plan-grow">{t.title}</span>
                  <span className="rn-mono-note">{data.courses.find((c) => c.id === t.courseId)?.name}</span>
                </div>
              ))}
              {!missing.length && <Empty>{data.topics.length ? 'Every topic is done.' : 'Topics you add to a course show up here.'}</Empty>}
            </div>
          </Section>
        </div>
      </div>
    </>
  )
}
