import { useMemo, useState, type KeyboardEvent } from 'react'
import { useVisuals } from '../../../components/layout/AppShell'
import { Button } from '../../../components/primitives/Button'
import type {
  NoteDocument,
  TaskItem,
  TaskPriority,
} from '../../../design/types'
import { matchesQuery } from '../../../domain/text'
import { Milestone } from './Milestone'
import {
  computeStageProgress,
  isStageCompleted,
  isStageOverdue,
} from './templates'
import type { RoadmapDocument, RoadmapStage } from './types'

type SortField = 'order' | 'startDate' | 'endDate' | 'priority' | 'progress'

const PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 1,
  high: 2,
  medium: 3,
  low: 4,
  none: 5,
}

const PRIORITY_CODE: Record<TaskPriority, string> = {
  urgent: 'P1',
  high: 'P2',
  medium: 'P3',
  low: 'P4',
  none: '—',
}

export interface RoadmapListProps {
  roadmap: RoadmapDocument
  tasks: TaskItem[]
  notes: NoteDocument[]
  todayDate: string
  selectedStageId: string | null
  onSelectStage: (stageId: string) => void
  onToggleStageDone: (stageId: string) => void
  onAddStage: (parentId: string | null) => void
  onMoveStageOrder: (stageId: string, direction: -1 | 1) => void
  onToggleMilestone: (milestoneId: string) => void
  onDeleteMilestone: (milestoneId: string) => void
  onRequestNewMilestone: () => void
  onOpenNote?: (noteId: string) => void
  onOpenCalendarDate?: (date: string) => void
}

export function RoadmapList({
  roadmap,
  tasks,
  notes,
  todayDate,
  selectedStageId,
  onSelectStage,
  onToggleStageDone,
  onAddStage,
  onMoveStageOrder,
  onToggleMilestone,
  onDeleteMilestone,
  onRequestNewMilestone,
  onOpenNote,
  onOpenCalendarDate,
}: RoadmapListProps) {
  const { Icon } = useVisuals()
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all')
  const [tagFilter, setTagFilter] = useState('all')
  const [sortBy, setSortBy] = useState<SortField>('order')

  const allTags = useMemo(() => {
    const set = new Set<string>()
    roadmap.stages.forEach((s) => s.tags.forEach((t) => set.add(t)))
    return [...set].sort()
  }, [roadmap.stages])

  const compareStages = (a: RoadmapStage, b: RoadmapStage): number => {
    if (sortBy === 'priority') {
      return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.order - b.order
    }
    if (sortBy === 'startDate') {
      return (a.startDate ?? '9999').localeCompare(b.startDate ?? '9999')
    }
    if (sortBy === 'endDate') {
      return (a.endDate ?? '9999').localeCompare(b.endDate ?? '9999')
    }
    if (sortBy === 'progress') {
      const pa = computeStageProgress(a, roadmap.stages, tasks, roadmap.statuses)
      const pb = computeStageProgress(b, roadmap.stages, tasks, roadmap.statuses)
      return pb - pa
    }
    return a.order - b.order
  }

  const stageMatches = (stage: RoadmapStage): boolean => {
    if (statusFilter !== 'all' && stage.statusId !== statusFilter) return false
    if (priorityFilter !== 'all' && stage.priority !== priorityFilter) return false
    if (tagFilter !== 'all' && !stage.tags.includes(tagFilter)) return false
    if (query.trim()) {
      const hay = `${stage.title} ${stage.description} ${stage.tags.join(' ')}`
      if (!matchesQuery(hay, query)) return false
    }
    return true
  }

  const structuredRows = useMemo(() => {
    const roots = roadmap.stages
      .filter((s) => s.parentId === null)
      .sort(compareStages)

    const out: Array<{
      stage: RoadmapStage
      depth: 0 | 1
      isLastChild?: boolean
    }> = []

    for (const root of roots) {
      const children = roadmap.stages
        .filter((c) => c.parentId === root.id)
        .sort(compareStages)
        .filter(stageMatches)

      if (stageMatches(root) || children.length > 0) {
        out.push({ stage: root, depth: 0 })
        children.forEach((child, idx) => {
          out.push({
            stage: child,
            depth: 1,
            isLastChild: idx === children.length - 1,
          })
        })
      }
    }

    return out
  }, [
    priorityFilter,
    query,
    roadmap.stages,
    roadmap.statuses,
    sortBy,
    statusFilter,
    tagFilter,
    tasks,
  ])

  const handleRowKeyDown = (
    event: KeyboardEvent<HTMLDivElement>,
    stageId: string,
  ) => {
    if (event.altKey && event.key === 'ArrowUp') {
      event.preventDefault()
      onMoveStageOrder(stageId, -1)
    } else if (event.altKey && event.key === 'ArrowDown') {
      event.preventDefault()
      onMoveStageOrder(stageId, 1)
    }
  }

  return (
    <section className="rn-rm-list-wrap" aria-label="Roadmap nested list">
      {/* Filter & Sort Controls */}
      <div className="rn-rm-list-filters">
        <div className="rn-rm-list-search">
          <Icon name="search" size={14} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter stages, descriptions, #tags…"
            aria-label="Filter roadmap stages"
            className="rn-rm-list-search__input"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="rn-select"
        >
          <option value="all">All statuses</option>
          {[...roadmap.statuses]
            .sort((a, b) => a.order - b.order)
            .map((st) => (
              <option key={st.id} value={st.id}>
                {st.name}
              </option>
            ))}
        </select>

        <select
          value={priorityFilter}
          onChange={(e) =>
            setPriorityFilter(e.target.value as 'all' | TaskPriority)
          }
          aria-label="Filter by priority"
          className="rn-select"
        >
          <option value="all">All priorities</option>
          <option value="urgent">P1 · Urgent</option>
          <option value="high">P2 · High</option>
          <option value="medium">P3 · Medium</option>
          <option value="low">P4 · Low</option>
        </select>

        {allTags.length > 0 && (
          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            aria-label="Filter by tag"
            className="rn-select"
          >
            <option value="all">All #tags</option>
            {allTags.map((t) => (
              <option key={t} value={t}>
                #{t}
              </option>
            ))}
          </select>
        )}

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortField)}
          aria-label="Sort stages by"
          className="rn-select"
        >
          <option value="order">Sort: Roadmap order</option>
          <option value="startDate">Sort: Start date</option>
          <option value="endDate">Sort: Deadline</option>
          <option value="priority">Sort: Priority</option>
          <option value="progress">Sort: Progress %</option>
        </select>
      </div>

      {/* Hierarchical Tree Ledger */}
      <div className="rn-rm-tree-ledger">
        {structuredRows.map(({ stage, depth, isLastChild }) => {
          const done = isStageCompleted(stage, roadmap.statuses)
          const overdue = isStageOverdue(stage, roadmap.statuses, todayDate)
          const statusObj = roadmap.statuses.find(
            (s) => s.id === stage.statusId,
          )
          const isActive = statusObj?.kind === 'active'
          const progress = computeStageProgress(
            stage,
            roadmap.stages,
            tasks,
            roadmap.statuses,
          )
          const isSelected = stage.id === selectedStageId
          const linkedNotes = notes.filter(
            (n) => !n.trashed && stage.noteIds.includes(n.id),
          )
          const stageMilestones = roadmap.milestones.filter(
            (m) => m.stageId === stage.id,
          )

          return (
            <div key={stage.id} className="rn-rm-tree-group">
              <div
                className={[
                  'rn-rm-list-row',
                  depth === 1 ? 'rn-rm-list-row--child' : 'rn-rm-list-row--root',
                  isSelected ? 'is-selected' : '',
                  done ? 'is-done' : '',
                  overdue ? 'is-overdue' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onKeyDown={(e) => handleRowKeyDown(e, stage.id)}
              >
                {depth === 1 && (
                  <span className="rn-rm-tree-branch" aria-hidden="true">
                    {isLastChild ? '└─' : '├─'}
                  </span>
                )}

                <button
                  type="button"
                  className={`rn-rm-status-dot ${
                    done ? 'is-done' : isActive ? 'is-active' : ''
                  }`.trim()}
                  aria-label={`Toggle completion for ${stage.title}`}
                  onClick={() => onToggleStageDone(stage.id)}
                >
                  {done ? <Icon name="check" size={10} /> : null}
                </button>

                <button
                  type="button"
                  className="rn-rm-list-row__main"
                  onClick={() => onSelectStage(stage.id)}
                >
                  <strong className="rn-rm-list-row__title">
                    {stage.title}
                  </strong>
                  {statusObj && (
                    <span className="rn-badge">{statusObj.name}</span>
                  )}
                </button>

                {/* Linked Notes & Tags */}
                <div className="rn-rm-list-row__links">
                  {linkedNotes.map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      className="rn-wikilink-pill"
                      onClick={() => onOpenNote?.(note.id)}
                    >
                      [[{note.title}]]
                    </button>
                  ))}

                  {stage.tags.map((tag) => (
                    <span key={tag} className="rn-tag-inline">
                      #{tag}
                    </span>
                  ))}

                  {stage.dependencyIds.length > 0 && (
                    <span
                      className="rn-mono-note"
                      title="Has stage dependencies"
                    >
                      ↳ {stage.dependencyIds.length}
                    </span>
                  )}
                </div>

                {/* Dates, Priority & Progress */}
                <div className="rn-rm-list-row__metrics">
                  {(stage.startDate || stage.endDate) && (
                    <button
                      type="button"
                      className={`rn-task-date-btn ${
                        overdue ? 'rn-rm-text-danger' : ''
                      }`.trim()}
                      onClick={() =>
                        stage.endDate
                          ? onOpenCalendarDate?.(stage.endDate)
                          : stage.startDate
                            ? onOpenCalendarDate?.(stage.startDate)
                            : undefined
                      }
                    >
                      <span>
                        {stage.startDate ?? '…'} → {stage.endDate ?? '…'}
                      </span>
                    </button>
                  )}

                  <span
                    className="rn-priority-tag"
                    data-priority={stage.priority}
                  >
                    {PRIORITY_CODE[stage.priority]}
                  </span>

                  <div className="rn-rm-list-row__meter">
                    <div className="rn-rm-meter" aria-hidden="true">
                      <span
                        className={`rn-rm-meter__fill ${
                          overdue ? 'is-overdue' : ''
                        }`.trim()}
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    <span className="rn-mono-note">{progress}%</span>
                  </div>

                  <div className="rn-rm-list-row__quick">
                    {depth === 0 && (
                      <button
                        type="button"
                        className="rn-tree__quick-btn"
                        aria-label={`Add sub-stage under ${stage.title}`}
                        title="Add sub-stage"
                        onClick={() => onAddStage(stage.id)}
                      >
                        <Icon name="plus" size={12} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="rn-tree__quick-btn"
                      aria-label={`Move ${stage.title} up`}
                      title="Move up (⌥↑)"
                      onClick={() => onMoveStageOrder(stage.id, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="rn-tree__quick-btn"
                      aria-label={`Move ${stage.title} down`}
                      title="Move down (⌥↓)"
                      onClick={() => onMoveStageOrder(stage.id, 1)}
                    >
                      ↓
                    </button>
                  </div>
                </div>
              </div>

              {/* Milestones Attached to This Stage */}
              {depth === 0 &&
                stageMilestones.map((ms) => (
                  <Milestone
                    key={ms.id}
                    milestone={ms}
                    todayDate={todayDate}
                    variant="inline"
                    onToggleComplete={onToggleMilestone}
                    onOpenCalendarDate={onOpenCalendarDate}
                    onDelete={onDeleteMilestone}
                  />
                ))}
            </div>
          )
        })}

        {/* Unattached Roadmap-Wide Milestones */}
        {roadmap.milestones
          .filter((m) => !m.stageId)
          .map((ms) => (
            <Milestone
              key={ms.id}
              milestone={ms}
              todayDate={todayDate}
              variant="inline"
              onToggleComplete={onToggleMilestone}
              onOpenCalendarDate={onOpenCalendarDate}
              onDelete={onDeleteMilestone}
            />
          ))}

        {structuredRows.length === 0 && (
          <p className="rn-empty-inline">
            No stages match your current filters. Clear filters or add a new stage below.
          </p>
        )}
      </div>

      <div className="rn-rm-list-foot">
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<Icon name="plus" size={13} />}
          onClick={() => onAddStage(null)}
        >
          Add stage
        </Button>
        <Button
          size="sm"
          variant="outline"
          leadingIcon={<Icon name="goals" size={13} />}
          onClick={onRequestNewMilestone}
        >
          Add milestone
        </Button>
      </div>
    </section>
  )
}
