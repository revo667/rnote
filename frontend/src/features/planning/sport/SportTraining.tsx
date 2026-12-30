import { useState } from 'react'
import { Button } from '../../../components/primitives/Button'
import type { TaskItem } from '../../../design/types'
import { addDays, dayLabel, weekNumber } from '../../../domain/dates'
import * as vault from '../../../stores/vault'
import { WEEKDAYS, round, weekOf } from '../logic'
import type { ExerciseSet, Workout } from '../records'
import { DateInput } from '../roadmap/DateInput'
import { AddLine, Empty, IconAction, NumberField, Section } from '../shared'
import type { SportProps } from './SportView'

/** A workout that is also a task counts as done with that task. */
export const isDone = (w: Workout, tasks: TaskItem[]) => w.status === 'done' || (w.status === 'planned' && !!tasks.find((t) => t.id === w.taskId)?.completed)

export function setDone(w: Workout, tasks: TaskItem[], done: boolean) {
  vault.putRecord('workouts', { ...w, status: done ? 'done' : 'planned' })
  const task = tasks.find((t) => t.id === w.taskId)
  if (task && task.completed !== done) void vault.updateTask(task.id, { completed: done })
}

const newWorkout = (planId: string, date: string, title: string, status: Workout['status'] = 'planned'): Workout => ({ id: crypto.randomUUID(), planId, date, title, duration: null, status, taskId: null })

function WorkoutDetails({ workout: w, sets, all, tasks, plan, today, onOpenTask, onConfirm }: Pick<SportProps, 'tasks' | 'plan' | 'today' | 'onOpenTask' | 'onConfirm'> & { workout: Workout; sets: ExerciseSet[]; all: SportProps['data'] }) {
  const patch = (fields: Partial<Workout>) => vault.patchRecord('workouts', w.id, fields)
  const task = tasks.find((t) => t.id === w.taskId)
  const names = [...new Set(sets.map((s) => s.exercise))]
  const known = [...new Set(all.sets.map((s) => s.exercise))].filter((n) => !names.includes(n))
  const addSet = (exercise: string) => {
    // The next set starts from the last one of this exercise, here or in an earlier workout
    const before = all.workouts.filter((x) => x.date <= w.date && x.id !== w.id).reverse()
    const like = sets.filter((s) => s.exercise === exercise).at(-1) ?? before.flatMap((x) => all.sets.filter((s) => s.workoutId === x.id && s.exercise === exercise))[0]
    vault.putRecord('exercise_sets', {
      id: crypto.randomUUID(),
      workoutId: w.id,
      exercise,
      position: Math.max(-1, ...sets.map((s) => s.position)) + 1,
      repetitions: like?.repetitions ?? null,
      weight: like?.weight ?? null,
    })
  }
  const createTask = async () => {
    const id = await vault.createTask({ spaceId: plan.spaceId, noteId: null, title: w.title, priority: 'none', dueDate: w.date, dueTime: null, durationMinutes: w.duration })
    if (id) patch({ taskId: id })
  }
  return (
    <Section eyebrow={dayLabel(w.date, today)} title={w.title}>
      <div className="rn-plan-fields">
        <label className="rn-field">
          Name
          <input className="rn-input rn-input--sm" value={w.title} onChange={(e) => patch({ title: e.target.value })} />
        </label>
        <label className="rn-field">
          Day
          <DateInput
            className="rn-input rn-input--sm"
            value={w.date}
            onCommit={(date) => {
              if (!date) return
              patch({ date })
              if (task) void vault.updateTask(task.id, { dueDate: date })
            }}
          />
        </label>
        <label className="rn-field">
          Minutes
          <NumberField whole value={w.duration} onCommit={(duration) => patch({ duration })} />
        </label>
        <label className="rn-field">
          Status
          <select className="rn-select" value={w.status === 'rest' ? 'rest' : isDone(w, tasks) ? 'done' : 'planned'} onChange={(e) => (e.target.value === 'rest' ? patch({ status: 'rest' }) : setDone(w, tasks, e.target.value === 'done'))}>
            <option value="planned">Planned</option>
            <option value="done">Done</option>
            <option value="rest">Rest day</option>
          </select>
        </label>
      </div>

      {w.status !== 'rest' && (
        <>
          {names.map((name) => (
            <table key={name} className="rn-sport-sets">
              <thead>
                <tr>
                  <th colSpan={4}>
                    <strong>{name}</strong>
                  </th>
                </tr>
                <tr>
                  <th>Set</th>
                  <th>Reps</th>
                  <th>Weight (kg)</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sets
                  .filter((s) => s.exercise === name)
                  .map((s, i) => (
                    <tr key={s.id}>
                      <td>{i + 1}</td>
                      <td>
                        <NumberField whole aria-label={`${name}, set ${i + 1}, reps`} value={s.repetitions} onCommit={(repetitions) => vault.patchRecord('exercise_sets', s.id, { repetitions })} />
                      </td>
                      <td>
                        <NumberField aria-label={`${name}, set ${i + 1}, weight`} value={s.weight} onCommit={(weight) => vault.patchRecord('exercise_sets', s.id, { weight })} />
                      </td>
                      <td>
                        <IconAction icon="trash" label={`Delete set ${i + 1} of ${name}`} onClick={() => void vault.deleteRecords([{ table: 'exercise_sets', id: s.id }])} />
                      </td>
                    </tr>
                  ))}
                <tr>
                  <td colSpan={4}>
                    <button type="button" className="rn-link-btn" onClick={() => addSet(name)}>
                      + Set
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          ))}
          <AddLine placeholder="Add an exercise" onAdd={(name) => addSet(names.concat(known).find((n) => n.toLocaleLowerCase() === name.toLocaleLowerCase()) ?? name)} />
          {known.length > 0 && (
            <div className="rn-plan-bar">
              {known.slice(0, 8).map((name) => (
                <button key={name} type="button" className="rn-pill-toggle" onClick={() => addSet(name)}>
                  {name}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      <div className="rn-plan-bar">
        {w.status !== 'rest' &&
          (task ? (
            <button type="button" className="rn-link-btn" onClick={() => onOpenTask(task.id)}>
              Open task
            </button>
          ) : (
            <button type="button" className="rn-link-btn" onClick={() => void createTask()} title="The workout is in the calendar either way">
              Add to tasks
            </button>
          ))}
        <Button
          size="sm"
          variant="danger"
          className="rn-plan-bar__end"
          onClick={() =>
            onConfirm({
              title: 'Delete this workout?',
              detail: `“${w.title}” and its sets are deleted.${task ? ' Its task stays.' : ''} This cannot be undone.`,
              action: 'Delete workout',
              onConfirm: () => void vault.deleteRecords([{ table: 'workouts', id: w.id }]),
            })
          }
        >
          Delete workout
        </Button>
      </div>
    </Section>
  )
}

export function SportTraining(props: SportProps) {
  const { plan, today, tasks, data, day, setDay } = props
  const [selected, select] = useState<string | null>(null)
  const [exercise, setExercise] = useState('')
  const week = weekOf(day)
  const workout = data.workouts.find((w) => w.id === selected)
  const before = data.workouts.filter((w) => w.date >= addDays(week[0], -7) && w.date < week[0])
  const names = [...new Set(data.sets.map((s) => s.exercise))].sort((a, b) => a.localeCompare(b))
  const shown = names.includes(exercise) ? exercise : names[0]

  /** Last week's programme with its sets, but not done yet */
  const repeatWeek = () => {
    const made = before.map((w) => ({ old: w.id, next: { ...newWorkout(plan.id, addDays(w.date, 7), w.title, w.status === 'rest' ? 'rest' : 'planned'), duration: w.duration } }))
    vault.putRecords('workouts', made.map((m) => m.next))
    vault.putRecords('exercise_sets', made.flatMap((m) => data.sets.filter((s) => s.workoutId === m.old).map((s) => ({ ...s, id: crypto.randomUUID(), workoutId: m.next.id }))))
  }
  const history = data.workouts
    .filter((w) => isDone(w, tasks) && data.sets.some((s) => s.workoutId === w.id && s.exercise === shown))
    .reverse()
    .slice(0, 12)

  return (
    <>
      <div className="rn-plan-bar">
        <IconAction icon="chevron-left" label="Week before" onClick={() => setDay(addDays(day, -7))} />
        <strong>
          Week {weekNumber(day)} · {week[0]} – {week[6]}
        </strong>
        <IconAction icon="chevron-right" label="Week after" onClick={() => setDay(addDays(day, 7))} />
        {!week.includes(today) && (
          <button type="button" className="rn-link-btn" onClick={() => setDay(today)}>
            This week
          </button>
        )}
        {before.length > 0 && !data.workouts.some((w) => week.includes(w.date)) && (
          <Button size="sm" className="rn-plan-bar__end" onClick={repeatWeek}>
            Repeat last week
          </Button>
        )}
      </div>

      <div className="rn-plan-week">
        {week.map((date, i) => (
          <div key={date} className={`rn-plan-day ${date === today ? 'is-today' : ''}`.trim()}>
            <span className="rn-mono-note">
              {WEEKDAYS[i]} {Number(date.slice(8))}
            </span>
            {data.workouts
              .filter((w) => w.date === date)
              .map((w) => (
                <button key={w.id} type="button" className="rn-plan-block" data-color={w.status === 'rest' ? 'slate' : isDone(w, tasks) ? 'green' : 'cobalt'} aria-pressed={selected === w.id} onClick={() => select(selected === w.id ? null : w.id)}>
                  {w.title}
                  <span>{w.status === 'rest' ? 'Rest' : `${isDone(w, tasks) ? '✓ Done' : 'Planned'}${w.duration ? ` · ${w.duration} min` : ''}`}</span>
                </button>
              ))}
            <button
              type="button"
              className="rn-link-btn"
              aria-label={`Add a workout on ${date}`}
              onClick={() => {
                const made = newWorkout(plan.id, date, 'Workout')
                vault.putRecord('workouts', made)
                select(made.id)
              }}
            >
              + Workout
            </button>
            {!data.workouts.some((w) => w.date === date) && (
              <button type="button" className="rn-link-btn" aria-label={`Rest day on ${date}`} onClick={() => vault.putRecord('workouts', newWorkout(plan.id, date, 'Rest day', 'rest'))}>
                Rest day
              </button>
            )}
          </div>
        ))}
      </div>

      {workout && <WorkoutDetails key={workout.id} {...props} workout={workout} sets={data.sets.filter((s) => s.workoutId === workout.id)} all={data} />}

      <Section
        title="Exercise history"
        action={
          names.length > 0 && (
            <select className="rn-select" aria-label="Exercise" value={shown} onChange={(e) => setExercise(e.target.value)}>
              {names.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          )
        }
      >
        <div>
          {history.map((w) => (
            <div key={w.id} className="rn-plan-line">
              <span className="rn-mono-note">{w.date}</span>
              <span className="rn-plan-grow">
                {data.sets
                  .filter((s) => s.workoutId === w.id && s.exercise === shown)
                  .map((s) => `${s.repetitions ?? '–'} × ${s.weight === null ? '–' : round(s.weight, 2)} kg`)
                  .join(', ')}
              </span>
            </div>
          ))}
          {!history.length && <Empty>Workouts you mark as done show their sets here.</Empty>}
        </div>
      </Section>
    </>
  )
}
