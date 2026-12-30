import { useMemo } from 'react'
import type { TaskItem } from '../../../design/types'
import { daysBetween } from '../../../domain/dates'
import { Milestone } from './Milestone'
import {
  computeRoadmapProgress,
  computeStageProgress,
  isStageCompleted,
  isStageOverdue,
} from './templates'
import type { RoadmapDocument } from './types'

export interface RoadmapProgressProps {
  roadmap: RoadmapDocument
  tasks: TaskItem[]
  todayDate: string
  onSelectStage: (stageId: string) => void
  onToggleMilestone: (milestoneId: string) => void
  onOpenCalendarDate?: (date: string) => void
}

export function RoadmapProgress({
  roadmap,
  tasks,
  todayDate,
  onSelectStage,
  onToggleMilestone,
  onOpenCalendarDate,
}: RoadmapProgressProps) {
  const overallPct = useMemo(
    () => computeRoadmapProgress(roadmap, tasks),
    [roadmap, tasks],
  )

  const summary = useMemo(() => {
    const completedStages = roadmap.stages.filter((s) =>
      isStageCompleted(s, roadmap.statuses),
    )
    const overdueStages = roadmap.stages.filter((s) =>
      isStageOverdue(s, roadmap.statuses, todayDate),
    )

    const linkedTaskIds = new Set<string>()
    roadmap.stages.forEach((s) => s.taskIds.forEach((id) => linkedTaskIds.add(id)))
    const linkedTasks = tasks.filter((t) => linkedTaskIds.has(t.id))
    const doneTasks = linkedTasks.filter((t) => t.completed).length

    const sortedMilestones = [...roadmap.milestones].sort((a, b) =>
      a.targetDate.localeCompare(b.targetDate),
    )
    const upcomingMilestones = sortedMilestones.filter((m) => !m.completedAt)

    return {
      totalStages: roadmap.stages.length,
      completedCount: completedStages.length,
      pendingStagesCount: roadmap.stages.length - completedStages.length,
      overdueStages,
      linkedTasksTotal: linkedTasks.length,
      doneTasks,
      pendingTasks: linkedTasks.length - doneTasks,
      sortedMilestones,
      upcomingMilestones,
    }
  }, [roadmap.milestones, roadmap.stages, roadmap.statuses, tasks, todayDate])

  const rootPhases = useMemo(() => {
    const ordered = [...roadmap.stages].sort((a, b) => a.order - b.order)
    const roots = ordered.filter((s) => s.parentId === null)
    return roots.length > 0 ? roots : ordered
  }, [roadmap.stages])

  return (
    <section className="rn-rm-progress-wrap" aria-label="Roadmap progress analysis">
      {/* Executive Hero Strip */}
      <div className="rn-rm-progress-hero">
        <div className="rn-rm-progress-hero__score">
          <span className="rn-eyebrow">// OVERALL COMPLETION</span>
          <div className="rn-rm-progress-hero__num">{overallPct}%</div>
          <div className="rn-rm-meter rn-rm-meter--lg" aria-hidden="true">
            <span
              className="rn-rm-meter__fill"
              style={{ width: `${overallPct}%` }}
            />
          </div>
        </div>

        <div className="rn-rm-kpi-grid">
          <div className="rn-rm-kpi">
            <span className="rn-eyebrow">// STAGES</span>
            <strong className="rn-rm-kpi__val">
              {summary.completedCount} / {summary.totalStages}
            </strong>
            <span className="rn-mono-note">
              {summary.pendingStagesCount} active or queued
            </span>
          </div>

          <div className="rn-rm-kpi">
            <span className="rn-eyebrow">// LINKED TASKS</span>
            <strong className="rn-rm-kpi__val">
              {summary.doneTasks} / {summary.linkedTasksTotal}
            </strong>
            <span className="rn-mono-note">
              {summary.pendingTasks} remaining tasks
            </span>
          </div>

          <div className="rn-rm-kpi">
            <span
              className={`rn-eyebrow ${
                summary.overdueStages.length > 0 ? 'rn-eyebrow--alert' : ''
              }`.trim()}
            >
              // OVERDUE STAGES
            </span>
            <strong
              className={`rn-rm-kpi__val ${
                summary.overdueStages.length > 0 ? 'rn-rm-text-danger' : ''
              }`.trim()}
            >
              {summary.overdueStages.length}
            </strong>
            <span className="rn-mono-note">
              {summary.overdueStages.length === 0
                ? 'Schedule on track'
                : 'Needs rescheduling'}
            </span>
          </div>

          <div className="rn-rm-kpi">
            <span className="rn-eyebrow">// MILESTONES</span>
            <strong className="rn-rm-kpi__val">
              {summary.upcomingMilestones.length} upcoming
            </strong>
            <span className="rn-mono-note">
              {summary.upcomingMilestones[0]
                ? `Next: ${summary.upcomingMilestones[0].targetDate}`
                : `${summary.sortedMilestones.length} total`}
            </span>
          </div>
        </div>
      </div>

      {/* Two-Column Breakdown: Stage Schedule Variance vs Milestones & Alerts */}
      <div className="rn-rm-progress-cols">
        <section className="rn-section" aria-label="Stage breakdown and planned vs actual dates">
          <div className="rn-section__head">
            <div>
              <span className="rn-eyebrow">// PLANNED VS ACTUAL HORIZON</span>
              <h2 className="rn-section__title">Phase-by-phase breakdown</h2>
            </div>
          </div>

          <div className="rn-ledger">
            {rootPhases.map((phase) => {
              const pct = computeStageProgress(
                phase,
                roadmap.stages,
                tasks,
                roadmap.statuses,
              )
              const done = isStageCompleted(phase, roadmap.statuses)
              const overdue = isStageOverdue(
                phase,
                roadmap.statuses,
                todayDate,
              )
              const subStages = roadmap.stages.filter(
                (s) => s.parentId === phase.id,
              )
              const actualDate = phase.completedAt
                ? phase.completedAt.slice(0, 10)
                : null

              let varianceLabel = 'Unscheduled'
              if (done && actualDate && phase.endDate) {
                const diff = daysBetween(actualDate, phase.endDate)
                varianceLabel =
                  diff >= 0
                    ? `Actual: ${actualDate} (${diff === 0 ? 'on target' : `${diff}d early`})`
                    : `Actual: ${actualDate} (${Math.abs(diff)}d after plan)`
              } else if (done && actualDate) {
                varianceLabel = `Completed ${actualDate}`
              } else if (overdue && phase.endDate) {
                const late = Math.abs(daysBetween(todayDate, phase.endDate))
                varianceLabel = `${late}d overdue`
              } else if (phase.endDate) {
                const left = daysBetween(todayDate, phase.endDate)
                varianceLabel = left === 0 ? 'Due today' : `${left}d remaining`
              }

              return (
                <button
                  key={phase.id}
                  type="button"
                  className="rn-rm-phase-row"
                  onClick={() => onSelectStage(phase.id)}
                >
                  <div className="rn-rm-phase-row__top">
                    <strong>{phase.title}</strong>
                    <span className="rn-mono-note">{pct}%</span>
                  </div>

                  <div className="rn-rm-meter" aria-hidden="true">
                    <span
                      className={`rn-rm-meter__fill ${
                        overdue ? 'is-overdue' : ''
                      }`.trim()}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="rn-rm-phase-row__dates">
                    <span className="rn-mono-note">
                      Planned: {phase.startDate ?? '—'} → {phase.endDate ?? '—'}
                    </span>
                    <span
                      className={`rn-mono-note ${
                        overdue ? 'rn-rm-text-danger' : ''
                      }`.trim()}
                    >
                      {varianceLabel}
                    </span>
                  </div>

                  {subStages.length > 0 && (
                    <div className="rn-rm-phase-row__subs">
                      {subStages.map((sub) => {
                        const subDone = isStageCompleted(sub, roadmap.statuses)
                        const subPct = computeStageProgress(
                          sub,
                          roadmap.stages,
                          tasks,
                          roadmap.statuses,
                        )
                        return (
                          <span key={sub.id} className="rn-rm-sub-pill">
                            {subDone ? '✓' : '◉'} {sub.title} ({subPct}%)
                          </span>
                        )
                      })}
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        </section>

        <div className="rn-rm-progress-side">
          {summary.overdueStages.length > 0 && (
            <section className="rn-section" aria-label="Overdue stages">
              <div>
                <span className="rn-eyebrow rn-eyebrow--alert">
                  // DELAYED STAGES ({summary.overdueStages.length})
                </span>
                <h2 className="rn-section__title">Requires date adjustment</h2>
              </div>

              <div className="rn-ledger">
                {summary.overdueStages.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    className="rn-rm-alert-row"
                    onClick={() => onSelectStage(st.id)}
                  >
                    <strong>{st.title}</strong>
                    <span className="rn-mono-note rn-rm-text-danger">
                      Target was {st.endDate}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="rn-section" aria-label="Roadmap milestones">
            <div>
              <span className="rn-eyebrow">
                // MILESTONES ({summary.sortedMilestones.length})
              </span>
              <h2 className="rn-section__title">Key checkpoints</h2>
            </div>

            {summary.sortedMilestones.length === 0 ? (
              <p className="rn-empty-inline">
                No milestones placed yet. Add diamond checkpoints on Timeline or List view.
              </p>
            ) : (
              <div className="rn-rm-ms-stack">
                {summary.sortedMilestones.map((ms) => {
                  const stage = ms.stageId
                    ? roadmap.stages.find((s) => s.id === ms.stageId)
                    : undefined
                  return (
                    <Milestone
                      key={ms.id}
                      milestone={ms}
                      todayDate={todayDate}
                      variant="card"
                      linkedStageTitle={stage?.title}
                      onToggleComplete={onToggleMilestone}
                      onOpenCalendarDate={onOpenCalendarDate}
                    />
                  )
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </section>
  )
}
