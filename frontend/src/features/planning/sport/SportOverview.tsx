import { useState } from 'react'
import { addDays, longDate } from '../../../domain/dates'
import * as vault from '../../../stores/vault'
import { dayId, mealTotals, round, sum, type Targets } from '../logic'
import type { SportDay } from '../records'
import { DateInput } from '../roadmap/DateInput'
import { Empty, IconAction, NumberField, Section, Stat } from '../shared'
import type { SportProps } from './SportView'
import { isDone } from './SportTraining'

export function DayBar({ day, setDay, today }: Pick<SportProps, 'day' | 'setDay' | 'today'>) {
  return (
    <div className="rn-plan-bar">
      <IconAction icon="chevron-left" label="Day before" onClick={() => setDay(addDays(day, -1))} />
      <strong>{longDate(day)}</strong>
      <IconAction icon="chevron-right" label="Day after" onClick={() => setDay(addDays(day, 1))} />
      <DateInput className="rn-input rn-input--sm" aria-label="Day" value={day} onCommit={(d) => d && setDay(d)} />
      {day !== today && (
        <button type="button" className="rn-link-btn" onClick={() => setDay(today)}>
          Today
        </button>
      )}
    </div>
  )
}

const TARGETS: [keyof Targets, string, number][] = [
  ['calories', 'Calories (kcal)', 1],
  ['protein', 'Protein (g)', 1],
  ['carbs', 'Carbs (g)', 1],
  ['fat', 'Fat (g)', 1],
  ['water', 'Water (ml)', 1],
  ['steps', 'Steps', 1],
  ['sleep', 'Sleep (hours)', 60],
  ['workout', 'Workout (min)', 1],
  ['weight', 'Weight (kg)', 1],
]

export const targetsOf = (plan: SportProps['plan']) => (plan.settings.targets as Targets | undefined) ?? {}

export function SportOverview({ plan, today, tasks, data, day, setDay }: SportProps) {
  const [editing, setEditing] = useState(false)
  const targets = targetsOf(plan)
  const entry: SportDay = data.days.find((d) => d.date === day) ?? { id: dayId(plan.id, day), planId: plan.id, date: day, weight: null, water: null, steps: null, sleep: null, notes: '' }
  const patch = (fields: Partial<SportDay>) => vault.putRecord('sport_daily', { ...entry, ...fields })
  const totals = mealTotals(data.meals.filter((m) => m.date === day))
  const workouts = data.workouts.filter((w) => w.date === day)
  const minutes = sum(workouts.filter((w) => isDone(w, tasks)), (w) => w.duration)
  const last = data.days.filter((d) => d.date < day && d.weight !== null).at(-1)

  return (
    <>
      <DayBar day={day} setDay={setDay} today={today} />
      <div className="rn-plan-stats">
        <Stat label="Weight" value={entry.weight ?? '—'} unit="kg">
          {entry.weight !== null && last && <span className="rn-mono-note">{`${entry.weight >= last.weight! ? '+' : '−'}${Math.abs(round(entry.weight - last.weight!))} kg since ${last.date}`}</span>}
          {targets.weight ? <span className="rn-mono-note">Target {targets.weight} kg</span> : null}
        </Stat>
        <Stat label="Calories" value={totals.calories} unit="kcal" target={targets.calories} />
        <Stat label="Water" value={entry.water ?? 0} unit="ml" target={targets.water} />
        <Stat label="Steps" value={entry.steps ?? 0} target={targets.steps} />
        <Stat label="Sleep" value={entry.sleep === null ? '—' : round(entry.sleep / 60)} unit="h" target={targets.sleep && round(targets.sleep / 60)} />
        <Stat label="Workout" value={minutes} unit="min" target={targets.workout} />
        <Stat label="Protein" value={totals.protein} unit="g" target={targets.protein} />
        <Stat label="Carbs" value={totals.carbs} unit="g" target={targets.carbs} />
        <Stat label="Fat" value={totals.fat} unit="g" target={targets.fat} />
      </div>

      <div className="rn-plan-columns">
        <div>
          <Section title="Write down">
            <div className="rn-plan-fields" key={day}>
              <label className="rn-field">
                Weight (kg)
                <NumberField value={entry.weight} onCommit={(n) => patch({ weight: n || null })} />
              </label>
              <label className="rn-field">
                Water (ml)
                <NumberField whole value={entry.water} onCommit={(water) => patch({ water })} />
              </label>
              <label className="rn-field">
                Steps
                <NumberField whole value={entry.steps} onCommit={(steps) => patch({ steps })} />
              </label>
              <label className="rn-field">
                Sleep (hours)
                <NumberField value={entry.sleep === null ? null : round(entry.sleep / 60, 2)} onCommit={(n) => patch({ sleep: n === null ? null : Math.min(1440, Math.round(n * 60)) })} />
              </label>
            </div>
            <div className="rn-plan-bar">
              {[200, 330, 500].map((ml) => (
                <button key={ml} type="button" className="rn-pill-toggle" onClick={() => patch({ water: (entry.water ?? 0) + ml })}>
                  + {ml} ml water
                </button>
              ))}
            </div>
            <textarea className="rn-plan-text" value={entry.notes} onChange={(e) => patch({ notes: e.target.value })} placeholder="How did the day feel?" aria-label="Notes for the day" />
          </Section>
        </div>
        <div>
          <Section title="Workouts">
            <div>
              {workouts.map((w) => (
                <div key={w.id} className="rn-plan-line">
                  <span className="rn-plan-grow">{w.title}</span>
                  <span className="rn-badge">{w.status === 'rest' ? 'Rest' : isDone(w, tasks) ? 'Done' : 'Planned'}</span>
                </div>
              ))}
              {!workouts.length && <Empty>No workout on this day. Plan the week in Training.</Empty>}
            </div>
          </Section>
          <Section
            title="Targets"
            action={
              <button type="button" className="rn-link-btn" onClick={() => setEditing(!editing)}>
                {editing ? 'Done' : 'Set targets'}
              </button>
            }
          >
            {editing ? (
              <div className="rn-plan-fields">
                {TARGETS.map(([key, label, unit]) => (
                  <label key={key} className="rn-field">
                    {label}
                    <NumberField
                      value={targets[key] ? round(targets[key] / unit, 2) : null}
                      onCommit={(n) => vault.patchRecord('plans', plan.id, { settings: { ...plan.settings, targets: { ...targets, [key]: n ? n * unit : null } } })}
                    />
                  </label>
                ))}
              </div>
            ) : (
              <Empty>{Object.values(targets).some(Boolean) ? 'Your targets are shown under each number.' : 'Set only the targets you care about. None is chosen for you.'}</Empty>
            )}
          </Section>
        </div>
      </div>
    </>
  )
}
