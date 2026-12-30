import { useMemo, useState } from 'react'
import { Button } from '../../../components/primitives/Button'
import { Dialog } from '../../../components/primitives/Dialog'
import { addMonths, longDate, monday, monthTitle } from '../../../domain/dates'
import * as vault from '../../../stores/vault'
import { WEEKDAYS, daysFrom, doneDays, entryId, habitRate, isDue, streaks } from '../logic'
import type { Habit, HabitEntry } from '../records'
import { DateInput } from '../roadmap/DateInput'
import { Check, ColorPicker, Empty, IconAction, PlanShell, Section, Stat, type PlanViewProps } from '../shared'

/** One entry for a habit and a day, whoever writes it */
export function toggleHabit(habitId: string, date: string, entries: HabitEntry[]) {
  const old = entries.find((e) => e.id === entryId(habitId, date))
  vault.putRecord('habit_entries', { id: entryId(habitId, date), habitId, date, value: null, ...old, completed: !old?.completed })
}

const newHabit = (planId: string, position: number, today: string): Habit => ({
  id: crypto.randomUUID(),
  planId,
  title: '',
  color: null,
  schedule: [1, 2, 3, 4, 5, 6, 7],
  position,
  startDate: today,
  archivedAt: null,
})

function HabitDialog({ habit, isNew, onClose, onDelete }: { habit: Habit; isNew: boolean; onClose: () => void; onDelete: () => void }) {
  const [draft, setDraft] = useState(habit)
  const patch = (fields: Partial<Habit>) => setDraft((d) => ({ ...d, ...fields }))
  const every = draft.schedule.length === 7
  return (
    <Dialog
      open
      onClose={onClose}
      title={isNew ? 'New habit' : 'Edit habit'}
      maxWidth={460}
      footer={
        <>
          {!isNew && (
            <Button variant="danger" onClick={onDelete}>
              Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="rn-habit-form" variant="primary" disabled={!draft.title.trim() || !draft.schedule.length}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="rn-habit-form"
        className="rn-form-grid"
        onSubmit={(e) => {
          e.preventDefault()
          if (!draft.title.trim() || !draft.schedule.length) return
          vault.putRecord('habits', { ...draft, title: draft.title.trim() })
          onClose()
        }}
      >
        <label className="rn-field">
          Name
          <input className="rn-input" value={draft.title} onChange={(e) => patch({ title: e.target.value })} placeholder="Read for 20 minutes" />
        </label>
        <div className="rn-field">
          Days
          <div className="rn-plan-days">
            {WEEKDAYS.map((name, i) => (
              <button
                key={name}
                type="button"
                aria-pressed={draft.schedule.includes(i + 1)}
                onClick={() => patch({ schedule: draft.schedule.includes(i + 1) ? draft.schedule.filter((d) => d !== i + 1) : [...draft.schedule, i + 1].sort() })}
              >
                {name}
              </button>
            ))}
          </div>
          <button type="button" className="rn-link-btn" disabled={every} onClick={() => patch({ schedule: [1, 2, 3, 4, 5, 6, 7] })}>
            Every day
          </button>
        </div>
        <label className="rn-field">
          Starts on
          <DateInput className="rn-input" value={draft.startDate} onCommit={(d) => d && patch({ startDate: d })} />
        </label>
        <div className="rn-field">
          Color
          <ColorPicker value={draft.color} onChange={(color) => patch({ color })} />
        </div>
      </form>
    </Dialog>
  )
}

export function HabitView({ plan, today, onBack, onAskAI, onConfirm }: PlanViewProps) {
  const all = vault.useVault((s) => s.records.habits)
  const entries = vault.useVault((s) => s.records.habit_entries)
  const [month, setMonth] = useState(today.slice(0, 8) + '01')
  const [editing, setEditing] = useState<{ habit: Habit; isNew: boolean } | null>(null)

  const habits = useMemo(() => all.filter((h) => h.planId === plan.id).sort((a, b) => a.position - b.position), [all, plan.id])
  const active = habits.filter((h) => !h.archivedAt)
  const archived = habits.filter((h) => h.archivedAt)
  const done = useMemo(() => new Map(habits.map((h) => [h.id, doneDays(h.id, entries)])), [habits, entries])
  const due = active.filter((h) => isDue(h, today))
  const doneToday = due.filter((h) => done.get(h.id)!.has(today)).length
  const next = addMonths(month, 1)
  const days = daysFrom(month, 31).filter((d) => d < next)
  const add = () => setEditing({ habit: newHabit(plan.id, Math.max(0, ...habits.map((h) => h.position)) + 1, today), isNew: true })
  const percent = (n: number | null) => (n === null ? '—' : `${n}%`)

  return (
    <PlanShell
      plan={plan}
      facts={`${active.length} active`}
      onBack={onBack}
      onAskAI={onAskAI}
      actions={
        <Button size="sm" variant="primary" onClick={add}>
          + New habit
        </Button>
      }
    >
      <Section eyebrow={longDate(today)} title="Today" action={<span className="rn-mono-note">{due.length ? `${doneToday} of ${due.length} done` : ''}</span>}>
        <div>
          {due.map((h) => (
            <div key={h.id} className="rn-plan-line" data-color={h.color ?? undefined}>
              <Check checked={done.get(h.id)!.has(today)} label={`Done today: ${h.title}`} onChange={() => toggleHabit(h.id, today, entries)} />
              <span className="rn-plan-dot" />
              <span className="rn-plan-grow">{h.title}</span>
              <span className="rn-mono-note">{streaks(h, done.get(h.id)!, today).current} in a row</span>
            </div>
          ))}
          {!active.length && <Empty>Add a first habit. It can be due every day or on days you choose.</Empty>}
          {active.length > 0 && !due.length && <Empty>Nothing is due today.</Empty>}
        </div>
      </Section>

      {active.length > 0 && (
        <Section
          title={monthTitle(month)}
          action={
            <div className="rn-plan-bar">
              <IconAction icon="chevron-left" label="Month before" onClick={() => setMonth(addMonths(month, -1))} />
              <button type="button" className="rn-link-btn" onClick={() => setMonth(today.slice(0, 8) + '01')}>
                This month
              </button>
              <IconAction icon="chevron-right" label="Month after" onClick={() => setMonth(next)} />
            </div>
          }
        >
          <div className="rn-habit-grid">
            <table>
              <thead>
                <tr>
                  <th />
                  {days.map((d) => (
                    <th key={d} className={d === today ? 'is-today' : ''}>
                      {Number(d.slice(8))}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {active.map((h) => (
                  <tr key={h.id} data-color={h.color ?? undefined}>
                    <th scope="row">{h.title}</th>
                    {days.map((d) => (
                      <td key={d}>
                        <button
                          type="button"
                          className={`rn-habit-cell ${isDue(h, d) ? '' : 'is-off'}`.trim()}
                          aria-pressed={done.get(h.id)!.has(d)}
                          aria-label={`${h.title}, ${d}`}
                          disabled={d > today}
                          onClick={() => toggleHabit(h.id, d, entries)}
                        >
                          {done.get(h.id)!.has(d) ? '✓' : ''}
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {active.map((h) => {
        const run = streaks(h, done.get(h.id)!, today)
        return (
          <Section
            key={h.id}
            eyebrow={h.schedule.length === 7 ? 'Every day' : h.schedule.map((d) => WEEKDAYS[d - 1]).join(' · ')}
            title={h.title}
            action={
              <div className="rn-plan-bar">
                <button type="button" className="rn-link-btn" onClick={() => setEditing({ habit: h, isNew: false })}>
                  Edit
                </button>
                <button type="button" className="rn-link-btn" onClick={() => vault.patchRecord('habits', h.id, { archivedAt: new Date().toISOString() })}>
                  Archive
                </button>
              </div>
            }
          >
            <div className="rn-plan-stats">
              <Stat label="Streak now" value={run.current} />
              <Stat label="Longest streak" value={run.longest} />
              <Stat label="This week" value={percent(habitRate(h, done.get(h.id)!, monday(today), today))} />
              <Stat label={monthTitle(month)} value={percent(habitRate(h, done.get(h.id)!, month, days[days.length - 1] < today ? days[days.length - 1] : today))} />
            </div>
          </Section>
        )
      })}

      {archived.length > 0 && (
        <Section title="Archived">
          <div>
            {archived.map((h) => (
              <div key={h.id} className="rn-plan-line">
                <span className="rn-plan-grow">{h.title}</span>
                <button type="button" className="rn-link-btn" onClick={() => vault.patchRecord('habits', h.id, { archivedAt: null })}>
                  Bring back
                </button>
              </div>
            ))}
          </div>
        </Section>
      )}

      {editing && (
        <HabitDialog
          {...editing}
          onClose={() => setEditing(null)}
          onDelete={() => {
            const { habit } = editing
            setEditing(null)
            onConfirm({
              title: 'Delete this habit?',
              detail: `“${habit.title}” and all its entries are deleted. Archiving keeps them. This cannot be undone.`,
              action: 'Delete habit',
              onConfirm: () => void vault.deleteRecords([{ table: 'habits', id: habit.id }]),
            })
          }}
        />
      )}
    </PlanShell>
  )
}
