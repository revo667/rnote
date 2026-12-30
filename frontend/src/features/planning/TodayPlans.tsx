import { useState, type ReactNode } from 'react'
import { useVisuals } from '../../components/layout/AppShell'
import type { TaskItem } from '../../design/types'
import * as vault from '../../stores/vault'
import { countdown } from './academic/AcademicOverview'
import { toggleHabit } from './habits/HabitView'
import { bookProgress, doneDays, goalProgress, isDue, isLate, mealTotals, sum, takesPlace, type Targets } from './logic'
import { Check, Empty, Meter } from './shared'
import { isDone, setDone } from './sport/SportTraining'
import { planFacts, planItems, type PlanItem } from './summary'
import './planning.css'
import './roadmap/roadmap.css'
import './plans.css'

const Row = ({ children }: { children: ReactNode }) => <div className="rn-plan-line">{children}</div>

/** What a plan has for today */
function PlanToday({ plan, tasks, today }: { plan: PlanItem; tasks: TaskItem[]; today: string }) {
  const records = vault.useVault((s) => s.records)
  const roadmaps = vault.useVault((s) => s.roadmaps)
  const own = <T extends { planId: string }>(rows: T[]) => rows.filter((r) => r.planId === plan.id)
  const [facts, percent] = planFacts(plan, records, roadmaps, tasks, today)

  if (plan.template === 'habit') {
    const due = own(records.habits).filter((h) => !h.archivedAt && isDue(h, today)).sort((a, b) => a.position - b.position)
    if (!due.length) return <Empty>No habit is due today.</Empty>
    return due.map((h) => (
      <Row key={h.id}>
        <Check small checked={doneDays(h.id, records.habit_entries).has(today)} label={`Done today: ${h.title}`} onChange={() => toggleHabit(h.id, today, records.habit_entries)} />
        <span className="rn-plan-grow">{h.title}</span>
      </Row>
    ))
  }
  if (plan.template === 'sport') {
    const targets = (records.plans.find((p) => p.id === plan.id)?.settings.targets as Targets | undefined) ?? {}
    const { calories } = mealTotals(own(records.meals).filter((m) => m.date === today))
    const day = own(records.sport_daily).find((d) => d.date === today)
    const of = (value: number, target: number | null | undefined, unit: string) => `${value}${target ? ` of ${target}` : ''} ${unit}`
    return (
      <>
        {own(records.workouts)
          .filter((w) => w.date === today)
          .map((w) => (
            <Row key={w.id}>
              {w.status !== 'rest' && <Check small checked={isDone(w, tasks)} label={`Done: ${w.title}`} onChange={() => setDone(w, tasks, !isDone(w, tasks))} />}
              <span className="rn-plan-grow">{w.title}</span>
              {w.duration && <span className="rn-mono-note">{w.duration} min</span>}
            </Row>
          ))}
        <Row>
          <span className="rn-mono-note rn-plan-grow">
            {of(calories, targets.calories, 'kcal')} · {of(day?.water ?? 0, targets.water, 'ml water')}
          </span>
        </Row>
      </>
    )
  }
  if (plan.template === 'academic') {
    const courses = own(records.courses)
    const course = (id: string) => courses.find((c) => c.id === id)
    const exam = records.exams.filter((e) => course(e.courseId) && e.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0]
    const lessons = records.course_schedule.filter((s) => course(s.courseId) && takesPlace(s, today)).sort((a, b) => a.startTime.localeCompare(b.startTime))
    const studied = sum(records.study_sessions.filter((s) => course(s.courseId) && s.date === today), (s) => s.duration)
    return (
      <>
        {lessons.map((s) => (
          <Row key={s.id}>
            <span className="rn-mono-note">{s.startTime}</span>
            <span className="rn-plan-grow">{course(s.courseId)!.name}</span>
          </Row>
        ))}
        {exam && (
          <Row>
            <span className="rn-plan-grow">{exam.title}</span>
            <span className="rn-badge">{countdown(exam.date, today)}</span>
          </Row>
        )}
        {(studied > 0 || (!exam && !lessons.length)) && (
          <Row>
            <span className="rn-mono-note rn-plan-grow">{studied} min studied today</span>
          </Row>
        )}
      </>
    )
  }
  if (plan.template === 'goals') {
    const goals = own(records.goals).filter((g) => !g.parentId && g.status === 'active').sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'))
    if (!goals.length) return <Empty>No active goal.</Empty>
    return goals.slice(0, 4).map((g) => {
      const done = goalProgress(g, records, tasks)
      return (
        <Row key={g.id}>
          <span className="rn-plan-grow">{g.title}</span>
          {isLate(g, today) && <span className="rn-badge rn-badge--alert">Overdue</span>}
          <span style={{ width: 60 }}>
            <Meter value={done} label={`${done}%`} />
          </span>
          <span className="rn-mono-note">{done}%</span>
        </Row>
      )
    })
  }
  if (plan.template === 'reading') {
    const books = own(records.books).filter((b) => b.status === 'reading')
    if (!books.length) return <Empty>No book is open.</Empty>
    return books.slice(0, 4).map((b) => (
      <Row key={b.id}>
        <span className="rn-plan-grow">{b.title}</span>
        <span className="rn-mono-note">{bookProgress(b) === null ? `Page ${b.pagesCurrent}` : `${bookProgress(b)}%`}</span>
      </Row>
    ))
  }
  return (
    <Row>
      <span className="rn-mono-note rn-plan-grow">{facts}</span>
      {percent && <span className="rn-mono-note">{percent}</span>}
    </Row>
  )
}

/** The plans the user picked for Today. Without plans there is nothing here. */
export function TodayPlans({ tasks, today, onOpen }: { tasks: TaskItem[]; today: string; onOpen: (id: string) => void }) {
  const { Icon } = useVisuals()
  const [choosing, setChoosing] = useState(false)
  const records = vault.useVault((s) => s.records.plans)
  const roadmaps = vault.useVault((s) => s.roadmaps)
  const chosen = vault.useVault((s) => s.settings.todayPlans as string[] | undefined) ?? []
  const all = planItems(records, roadmaps)
  const shown = chosen.map((id) => all.find((p) => p.id === id)).filter((p) => !!p)
  if (!all.length) return null
  return (
    <section className="rn-section" aria-labelledby="rn-today-plans-heading">
      <div className="rn-section__head">
        <div>
          <span className="rn-eyebrow">// PLANNING</span>
          <h2 id="rn-today-plans-heading" className="rn-section__title">
            Your plans
          </h2>
        </div>
        <button type="button" className="rn-link-btn" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
          {choosing ? 'Done' : 'Choose plans'}
        </button>
      </div>
      {choosing ? (
        <div className="rn-sync-checks">
          {all.map((p) => (
            <label key={p.id}>
              <input
                type="checkbox"
                checked={chosen.includes(p.id)}
                onChange={(e) => vault.saveSetting('todayPlans', e.target.checked ? [...shown.map((x) => x.id), p.id] : chosen.filter((id) => id !== p.id))}
              />
              {p.title} <span className="rn-mono-note">{p.kind}</span>
            </label>
          ))}
        </div>
      ) : (
        shown.map((p) => (
          <div key={p.id}>
            <button type="button" className="rn-link-btn" onClick={() => onOpen(p.id)}>
              {p.title} <Icon name="chevron-right" size={11} />
            </button>
            <PlanToday plan={p} tasks={tasks} today={today} />
          </div>
        ))
      )}
      {!choosing && !shown.length && <Empty>Choose which plans to see here.</Empty>}
    </section>
  )
}
