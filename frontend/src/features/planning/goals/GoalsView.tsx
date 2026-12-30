import { useMemo, useState } from 'react'
import { Button } from '../../../components/primitives/Button'
import type { TaskPriority } from '../../../design/types'
import { dayLabel } from '../../../domain/dates'
import * as vault from '../../../stores/vault'
import { goalProgress, isLate } from '../logic'
import type { Goal } from '../records'
import { DateInput } from '../roadmap/DateInput'
import { AddLine, Check, Empty, IconAction, Links, Meter, NumberField, PlanShell, Section, Stat, type PlanViewProps } from '../shared'

const FILTERS = { open: 'Open', late: 'Overdue', done: 'Completed', all: 'All' }
const PRIORITIES: TaskPriority[] = ['urgent', 'high', 'medium', 'low', 'none']

const newGoal = (planId: string, title: string, parentId: string | null, position: number): Goal => ({
  id: crypto.randomUUID(),
  planId,
  parentId,
  title,
  description: '',
  startDate: null,
  dueDate: null,
  priority: 'none',
  status: 'active',
  progress: 0,
  auto: true,
  noteIds: [],
  taskIds: [],
  position,
  completedAt: null,
})

export function GoalsView({ plan, today, notes, tasks, onBack, onOpenNote, onOpenTask, onToggleTask, onAskAI, onConfirm }: PlanViewProps) {
  const records = vault.useVault((s) => s.records)
  const [filter, setFilter] = useState<keyof typeof FILTERS>('open')
  const [open, setOpen] = useState<string | null>(null)
  const goals = useMemo(() => records.goals.filter((g) => g.planId === plan.id).sort((a, b) => a.position - b.position), [records.goals, plan.id])
  const live = useMemo(() => notes.filter((n) => !n.trashed), [notes])

  const patch = (id: string, fields: Partial<Goal>) => vault.patchRecord('goals', id, fields)
  const setStatus = (g: Goal, status: Goal['status']) => patch(g.id, { status, completedAt: status === 'done' ? new Date().toISOString() : null })
  const add = (title: string, parentId: string | null) => vault.putRecord('goals', newGoal(plan.id, title, parentId, Math.max(0, ...goals.map((g) => g.position)) + 1))
  const addTask = async (g: Goal, title: string) => {
    const id = await vault.createTask({ spaceId: plan.spaceId, noteId: null, title, priority: g.priority, dueDate: g.dueDate, dueTime: null, durationMinutes: null })
    // The goal may have changed while the task was being saved
    const now = vault.useVault.getState().records.goals.find((x) => x.id === g.id)
    if (id && now) patch(g.id, { taskIds: [...now.taskIds, id] })
  }
  const fits = (g: Goal): boolean =>
    filter === 'all' || (filter === 'open' ? g.status !== 'done' : filter === 'late' ? isLate(g, today) : g.status === 'done') || goals.some((x) => x.parentId === g.id && fits(x))

  const row = (g: Goal, depth: number) => {
    const progress = goalProgress(g, records, tasks)
    const milestones = records.goal_milestones.filter((m) => m.goalId === g.id).sort((a, b) => a.position - b.position)
    const inside = goals.filter((x) => x.parentId === g.id)
    const late = isLate(g, today)
    return (
      <div key={g.id} className={`rn-goal ${g.status === 'done' ? 'is-done' : ''}`.trim()} style={depth ? { marginLeft: 28, borderBottom: 0 } : undefined}>
        <div className="rn-goal__row">
          <Check checked={g.status === 'done'} label={`Reached: ${g.title}`} onChange={() => setStatus(g, g.status === 'done' ? 'active' : 'done')} />
          <button type="button" className="rn-goal__name" aria-expanded={open === g.id} onClick={() => setOpen(open === g.id ? null : g.id)}>
            {g.title}
          </button>
          <span>
            {late ? <span className="rn-badge rn-badge--alert">Overdue</span> : g.status === 'paused' ? <span className="rn-badge">Paused</span> : g.priority !== 'none' && <span className="rn-badge">{g.priority}</span>}
          </span>
          <span className="rn-mono-note">{g.dueDate ? dayLabel(g.dueDate, today) : 'No end'}</span>
          <span className="rn-mono-note">{progress}%</span>
        </div>
        <Meter value={progress} label={`${progress}% reached`} />
        {open === g.id && (
          <div className="rn-goal__details">
            <div className="rn-plan-fields">
              <label className="rn-field">
                Name
                <input className="rn-input rn-input--sm" value={g.title} onChange={(e) => patch(g.id, { title: e.target.value })} />
              </label>
              <label className="rn-field">
                Start
                <DateInput className="rn-input rn-input--sm" value={g.startDate} max={g.dueDate ?? undefined} onCommit={(startDate) => patch(g.id, { startDate })} />
              </label>
              <label className="rn-field">
                End
                <DateInput className="rn-input rn-input--sm" value={g.dueDate} min={g.startDate ?? undefined} onCommit={(dueDate) => patch(g.id, { dueDate })} />
              </label>
              <label className="rn-field">
                Priority
                <select className="rn-select" value={g.priority} onChange={(e) => patch(g.id, { priority: e.target.value as TaskPriority })}>
                  {PRIORITIES.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label className="rn-field">
                Status
                <select className="rn-select" value={g.status} onChange={(e) => setStatus(g, e.target.value as Goal['status'])}>
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="done">Completed</option>
                </select>
              </label>
              <label className="rn-field">
                Progress
                <select className="rn-select" value={g.auto ? 'auto' : 'own'} onChange={(e) => patch(g.id, { auto: e.target.value === 'auto', progress })}>
                  <option value="auto">Worked out</option>
                  <option value="own">Set by hand</option>
                </select>
              </label>
              {!g.auto && (
                <label className="rn-field">
                  Percent
                  <NumberField whole value={g.progress} onCommit={(n) => patch(g.id, { progress: Math.min(100, n ?? 0) })} />
                </label>
              )}
            </div>
            {g.startDate && g.dueDate && g.dueDate < g.startDate && <span className="rn-sync-error">This goal ends before it starts.</span>}
            <textarea className="rn-plan-text" value={g.description} onChange={(e) => patch(g.id, { description: e.target.value })} placeholder="What does reaching this look like?" aria-label="Description" />
            <Section title="Milestones">
              <div>
                {milestones.map((m) => (
                  <div key={m.id} className="rn-plan-line">
                    <Check small checked={m.completed} label={`Reached: ${m.title}`} onChange={() => vault.putRecord('goal_milestones', { ...m, completed: !m.completed })} />
                    <input className="rn-input rn-input--sm rn-plan-grow" value={m.title} aria-label="Milestone" onChange={(e) => vault.putRecord('goal_milestones', { ...m, title: e.target.value })} />
                    <DateInput className="rn-input rn-input--sm" aria-label={`Date of ${m.title}`} value={m.dueDate} onCommit={(dueDate) => vault.putRecord('goal_milestones', { ...m, dueDate })} />
                    <IconAction icon="trash" label={`Delete “${m.title}”`} onClick={() => void vault.deleteRecords([{ table: 'goal_milestones', id: m.id }])} />
                  </div>
                ))}
              </div>
              <AddLine placeholder="Add a milestone" onAdd={(title) => vault.putRecord('goal_milestones', { id: crypto.randomUUID(), goalId: g.id, title, dueDate: null, completed: false, position: milestones.length ? milestones[milestones.length - 1].position + 1 : 0 })} />
            </Section>
            <Section title="Tasks">
              <Links kind="task" ids={g.taskIds} items={tasks} onChange={(taskIds) => patch(g.id, { taskIds })} onOpen={onOpenTask} onToggle={onToggleTask} />
              <AddLine placeholder="Create a task for this goal" onAdd={(title) => void addTask(g, title)} />
            </Section>
            <Section title="Notes">
              <Links kind="note" ids={g.noteIds} items={live} onChange={(noteIds) => patch(g.id, { noteIds })} onOpen={onOpenNote} />
            </Section>
            <AddLine placeholder="Add a sub-goal" onAdd={(title) => add(title, g.id)} />
            <div>
              <Button
                size="sm"
                variant="danger"
                onClick={() =>
                  onConfirm({
                    title: 'Delete this goal?',
                    detail: `“${g.title}”, its sub-goals and milestones are deleted. Linked tasks and notes stay. This cannot be undone.`,
                    action: 'Delete goal',
                    onConfirm: () => void vault.deleteRecords([{ table: 'goals', id: g.id }]),
                  })
                }
              >
                Delete goal
              </Button>
            </div>
          </div>
        )}
        {inside.filter(fits).map((x) => row(x, depth + 1))}
      </div>
    )
  }

  const top = goals.filter((g) => !g.parentId || !goals.some((x) => x.id === g.parentId))
  const shown = top.filter(fits)
  const running = top.filter((g) => g.status === 'active')
  return (
    <PlanShell plan={plan} facts={`${goals.length} ${goals.length === 1 ? 'goal' : 'goals'}`} onBack={onBack} onAskAI={onAskAI}>
      <div className="rn-plan-stats">
        <Stat label="Active" value={goals.filter((g) => g.status === 'active').length} />
        <Stat label="Completed" value={goals.filter((g) => g.status === 'done').length} />
        <Stat label="Overdue" value={goals.filter((g) => isLate(g, today)).length} />
        <Stat label="Average progress" value={running.length ? `${Math.round(running.reduce((n, g) => n + goalProgress(g, records, tasks), 0) / running.length)}%` : '—'} />
      </div>
      <div className="rn-plan-bar">
        <div className="rn-segmented">
          {(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} className={`rn-segmented__btn ${filter === f ? 'is-active' : ''}`.trim()} onClick={() => setFilter(f)}>
              {FILTERS[f]}
            </button>
          ))}
        </div>
      </div>
      <div>
        {shown.map((g) => row(g, 0))}
        {!shown.length && <Empty>{goals.length ? 'No goal fits this filter.' : 'Write down a first goal. Sub-goals, milestones and tasks can come later.'}</Empty>}
      </div>
      <AddLine placeholder="Add a goal" onAdd={(title) => add(title, null)} />
    </PlanShell>
  )
}
