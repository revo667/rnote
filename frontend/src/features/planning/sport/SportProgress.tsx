import { useState } from 'react'
import { addDays, addMonths, daysBetween, monday } from '../../../domain/dates'
import { daysFrom, sum } from '../logic'
import { DateInput } from '../roadmap/DateInput'
import { Chart, type Point } from '../shared'
import { isDone } from './SportTraining'
import { targetsOf } from './SportOverview'
import type { SportProps } from './SportView'

const RANGES = { week: 'Week', month: 'Month', custom: 'Own range' }
const short = (d: string) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}`

export function SportProgress({ plan, today, tasks, data }: SportProps) {
  const [range, setRange] = useState<keyof typeof RANGES>('month')
  const [own, setOwn] = useState({ from: addMonths(today, -3), to: today })
  const [exercise, setExercise] = useState('')
  const to = range === 'custom' ? own.to : today
  const from = range === 'custom' ? own.from : range === 'week' ? addDays(today, -6) : addDays(today, -29)
  const valid = from <= to && daysBetween(from, to) <= 732
  const days = valid ? daysFrom(from, daysBetween(from, to) + 1) : []
  const targets = targetsOf(plan)

  const weights = new Map(data.days.map((d) => [d.date, d.weight]))
  const calories = new Map<string, number>()
  for (const m of data.meals) if (m.calories !== null) calories.set(m.date, (calories.get(m.date) ?? 0) + m.calories)
  const done = data.workouts.filter((w) => isDone(w, tasks) && w.date >= from && w.date <= to)
  const weeks = [...new Set(days.map(monday))]
  const names = [...new Set(data.sets.map((s) => s.exercise))].sort((a, b) => a.localeCompare(b))
  const shown = names.includes(exercise) ? exercise : names[0]
  const best: Point[] = done.flatMap((w) => {
    const lifted = data.sets.filter((s) => s.workoutId === w.id && s.exercise === shown && s.weight !== null).map((s) => s.weight!)
    return lifted.length ? [{ label: short(w.date), value: Math.max(...lifted) }] : []
  })

  return (
    <>
      <div className="rn-plan-bar">
        <div className="rn-segmented">
          {(Object.keys(RANGES) as (keyof typeof RANGES)[]).map((r) => (
            <button key={r} type="button" aria-pressed={range === r} className={`rn-segmented__btn ${range === r ? 'is-active' : ''}`.trim()} onClick={() => setRange(r)}>
              {RANGES[r]}
            </button>
          ))}
        </div>
        {range === 'custom' && (
          <>
            <DateInput className="rn-input rn-input--sm" aria-label="From" value={own.from} onCommit={(d) => d && setOwn({ ...own, from: d })} />
            <DateInput className="rn-input rn-input--sm" aria-label="To" value={own.to} onCommit={(d) => d && setOwn({ ...own, to: d })} />
          </>
        )}
        {!valid && <span className="rn-sync-error">Choose a range of up to two years that ends after it starts.</span>}
      </div>
      {valid && (
        <>
          <Chart title="Weight" kind="line" unit="kg" target={targets.weight} points={days.map((d) => ({ label: short(d), value: weights.get(d) ?? null }))} />
          <Chart title="Calories" kind="bar" unit="kcal" target={targets.calories} points={days.map((d) => ({ label: short(d), value: calories.get(d) ?? null }))} />
          <Chart title="Workouts per week" kind="bar" unit="workouts" points={weeks.map((w) => ({ label: short(w), value: done.filter((x) => monday(x.date) === w).length }))} />
          <Chart title="Workout time per week" kind="bar" unit="min" points={weeks.map((w) => ({ label: short(w), value: sum(done.filter((x) => monday(x.date) === w), (x) => x.duration) }))} />
          {shown && (
            <>
              <div className="rn-plan-bar">
                <select className="rn-select" aria-label="Exercise" value={shown} onChange={(e) => setExercise(e.target.value)}>
                  {names.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </div>
              <Chart title={`${shown}: heaviest set`} kind="line" unit="kg" points={best} />
            </>
          )}
        </>
      )}
    </>
  )
}
