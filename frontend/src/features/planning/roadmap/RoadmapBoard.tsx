import { useMemo, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react'
import { useVisuals } from '../../../components/layout/AppShell'
import { Button } from '../../../components/primitives/Button'
import {
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
} from '../../../components/primitives/Menu'
import type { TaskItem, TaskPriority } from '../../../design/types'
import { computeStageProgress, isStageOverdue } from './templates'
import type {
  RoadmapDocument,
  RoadmapStage,
  RoadmapStatus,
  RoadmapStatusKind,
} from './types'

const PRIORITY_CODE: Record<TaskPriority, string> = {
  urgent: 'P1',
  high: 'P2',
  medium: 'P3',
  low: 'P4',
  none: '',
}

const STATUS_KINDS: Array<{ id: RoadmapStatusKind; label: string }> = [
  { id: 'backlog', label: 'Backlog / Queued' },
  { id: 'active', label: 'Active / In Progress' },
  { id: 'review', label: 'Review / Verification' },
  { id: 'done', label: 'Done / Completed' },
]

export interface RoadmapBoardProps {
  roadmap: RoadmapDocument
  tasks: TaskItem[]
  todayDate: string
  selectedStageId: string | null
  onSelectStage: (stageId: string) => void
  onMoveStageToStatus: (
    stageId: string,
    targetStatusId: string,
    beforeStageId?: string | null,
  ) => void
  onAddStageInStatus: (statusId: string, title: string) => void
  onAddStatusColumn: (name: string, kind: RoadmapStatusKind) => void
  onUpdateStatusColumn: (
    statusId: string,
    patch: Partial<RoadmapStatus>,
  ) => void
  onDeleteStatusColumn: (statusId: string) => void
}

export function RoadmapBoard({
  roadmap,
  tasks,
  todayDate,
  selectedStageId,
  onSelectStage,
  onMoveStageToStatus,
  onAddStageInStatus,
  onAddStatusColumn,
  onUpdateStatusColumn,
  onDeleteStatusColumn,
}: RoadmapBoardProps) {
  const { Icon } = useVisuals()
  const [dragStageId, setDragStageId] = useState<string | null>(null)
  const [dropHint, setDropHint] = useState<{
    statusId: string
    beforeStageId: string | null
  } | null>(null)
  const [columnDrafts, setColumnDrafts] = useState<Record<string, string>>({})
  const [addingColumn, setAddingColumn] = useState(false)
  const [newColName, setNewColName] = useState('')
  const [newColKind, setNewColKind] = useState<RoadmapStatusKind>('review')
  const [editingStatusId, setEditingStatusId] = useState<string | null>(null)
  const [editingStatusName, setEditingStatusName] = useState('')

  const orderedStatuses = useMemo(
    () => [...roadmap.statuses].sort((a, b) => a.order - b.order),
    [roadmap.statuses],
  )

  const stagesByStatus = useMemo(() => {
    const map = new Map<string, RoadmapStage[]>()
    for (const st of orderedStatuses) map.set(st.id, [])
    const ordered = [...roadmap.stages].sort((a, b) => a.order - b.order)
    for (const stage of ordered) {
      const bucket = map.get(stage.statusId) ?? map.get(orderedStatuses[0]?.id ?? '')
      bucket?.push(stage)
    }
    return map
  }, [orderedStatuses, roadmap.stages])

  const handleCardKeyDown = (
    event: KeyboardEvent<HTMLElement>,
    stage: RoadmapStage,
    colIndex: number,
  ) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelectStage(stage.id)
      return
    }
    if (!event.altKey) return
    if (event.key === 'ArrowRight' && orderedStatuses[colIndex + 1]) {
      event.preventDefault()
      onMoveStageToStatus(stage.id, orderedStatuses[colIndex + 1]!.id, null)
    } else if (event.key === 'ArrowLeft' && orderedStatuses[colIndex - 1]) {
      event.preventDefault()
      onMoveStageToStatus(stage.id, orderedStatuses[colIndex - 1]!.id, null)
    }
  }

  const handleColumnDrop = (
    event: DragEvent<HTMLElement>,
    targetStatusId: string,
    beforeStageId: string | null,
  ) => {
    event.preventDefault()
    const id = dragStageId || event.dataTransfer.getData('text/plain')
    if (id) {
      onMoveStageToStatus(id, targetStatusId, beforeStageId)
    }
    setDragStageId(null)
    setDropHint(null)
  }

  const submitAddStage = (event: FormEvent, statusId: string) => {
    event.preventDefault()
    const text = (columnDrafts[statusId] ?? '').trim()
    if (!text) return
    onAddStageInStatus(statusId, text)
    setColumnDrafts((prev) => ({ ...prev, [statusId]: '' }))
  }

  const submitNewColumn = (event: FormEvent) => {
    event.preventDefault()
    const clean = newColName.trim()
    if (!clean) return
    onAddStatusColumn(clean, newColKind)
    setNewColName('')
    setAddingColumn(false)
  }

  return (
    <section className="rn-rm-board-wrap" aria-label="Roadmap kanban board">
      <div className="rn-rm-subbar">
        <span className="rn-eyebrow">
          // {orderedStatuses.length} WORKFLOW COLUMNS · DRAG CARDS OR PRESS ⌥← / ⌥→
        </span>
        {dropHint && dragStageId && (
          <span className="rn-rm-drop-preview" role="status">
            Drop into{' '}
            <strong>
              {orderedStatuses.find((s) => s.id === dropHint.statusId)?.name}
            </strong>
          </span>
        )}
      </div>

      <div className="rn-rm-board">
        {orderedStatuses.map((status, colIndex) => {
          const items = stagesByStatus.get(status.id) ?? []
          const isColumnDropTarget =
            dropHint?.statusId === status.id && dropHint.beforeStageId === null

          return (
            <div
              key={status.id}
              className={`rn-rm-col rn-rm-col--${status.kind} ${
                isColumnDropTarget ? 'is-drop-target' : ''
              }`.trim()}
              onDragOver={(e) => {
                e.preventDefault()
                setDropHint({ statusId: status.id, beforeStageId: null })
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDropHint(null)
                }
              }}
              onDrop={(e) => handleColumnDrop(e, status.id, null)}
            >
              {/* Column Header */}
              <header className="rn-rm-col__head">
                <span
                  className={`rn-rm-status-dot ${
                    status.kind === 'done'
                      ? 'is-done'
                      : status.kind === 'active'
                        ? 'is-active'
                        : ''
                  }`.trim()}
                  aria-hidden="true"
                >
                  {status.kind === 'done' ? <Icon name="check" size={10} /> : null}
                </span>

                {editingStatusId === status.id ? (
                  <form
                    className="rn-rm-col__rename-form"
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (editingStatusName.trim()) {
                        onUpdateStatusColumn(status.id, {
                          name: editingStatusName.trim(),
                        })
                      }
                      setEditingStatusId(null)
                    }}
                  >
                    <input
                      type="text"
                      value={editingStatusName}
                      onChange={(e) => setEditingStatusName(e.target.value)}
                      onBlur={() => setEditingStatusId(null)}
                      aria-label="Column title"
                      className="rn-input rn-input--sm"
                      autoFocus
                    />
                  </form>
                ) : (
                  <strong className="rn-rm-col__title">{status.name}</strong>
                )}

                <span className="rn-rm-col__count">{items.length}</span>

                <Menu
                  label={`Column options for ${status.name}`}
                  align="end"
                  width={210}
                  triggerClassName="rn-icon-btn rn-icon-btn--sm rn-icon-btn--ghost"
                  trigger={<Icon name="more" size={13} />}
                >
                  {(close) => (
                    <>
                      <MenuItem
                        title="Rename column"
                        onSelect={() => {
                          setEditingStatusId(status.id)
                          setEditingStatusName(status.name)
                          close()
                        }}
                      />
                      <MenuSeparator />
                      <MenuLabel>Column Semantics</MenuLabel>
                      {STATUS_KINDS.map((k) => (
                        <MenuItem
                          key={k.id}
                          title={k.label}
                          selected={status.kind === k.id}
                          onSelect={() => {
                            onUpdateStatusColumn(status.id, { kind: k.id })
                            close()
                          }}
                        />
                      ))}
                      {orderedStatuses.length > 1 && items.length === 0 && (
                        <>
                          <MenuSeparator />
                          <MenuItem
                            title="Delete empty column"
                            danger
                            onSelect={() => {
                              onDeleteStatusColumn(status.id)
                              close()
                            }}
                          />
                        </>
                      )}
                    </>
                  )}
                </Menu>
              </header>

              {/* Stage Cards */}
              <div className="rn-rm-col__cards">
                {items.map((stage) => {
                  const progress = computeStageProgress(
                    stage,
                    roadmap.stages,
                    tasks,
                    roadmap.statuses,
                  )
                  const overdue = isStageOverdue(
                    stage,
                    roadmap.statuses,
                    todayDate,
                  )
                  const parentStage = stage.parentId
                    ? roadmap.stages.find((s) => s.id === stage.parentId)
                    : null
                  const linkedTasks = tasks.filter((t) =>
                    stage.taskIds.includes(t.id),
                  )
                  const isSelected = stage.id === selectedStageId
                  const showInsertBefore =
                    dropHint?.statusId === status.id &&
                    dropHint.beforeStageId === stage.id

                  return (
                    <article
                      key={stage.id}
                      draggable
                      tabIndex={0}
                      role="button"
                      aria-label={`${stage.title}, ${status.name}, ${progress}%`}
                      className={[
                        'rn-rm-card',
                        isSelected ? 'is-selected' : '',
                        overdue ? 'is-overdue' : '',
                        showInsertBefore ? 'is-drop-before' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onDragStart={(e) => {
                        setDragStageId(stage.id)
                        e.dataTransfer.setData('text/plain', stage.id)
                        e.dataTransfer.effectAllowed = 'move'
                      }}
                      onDragEnd={() => {
                        setDragStageId(null)
                        setDropHint(null)
                      }}
                      onDragOver={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        setDropHint({
                          statusId: status.id,
                          beforeStageId: stage.id,
                        })
                      }}
                      onDrop={(e) => {
                        e.stopPropagation()
                        handleColumnDrop(e, status.id, stage.id)
                      }}
                      onClick={() => onSelectStage(stage.id)}
                      onKeyDown={(e) => handleCardKeyDown(e, stage, colIndex)}
                    >
                      {parentStage && (
                        <span className="rn-rm-card__parent">
                          {parentStage.title}
                        </span>
                      )}

                      <div className="rn-rm-card__top">
                        <strong className="rn-rm-card__title">
                          {stage.title}
                        </strong>
                        {PRIORITY_CODE[stage.priority] && (
                          <span
                            className="rn-priority-tag"
                            data-priority={stage.priority}
                          >
                            {PRIORITY_CODE[stage.priority]}
                          </span>
                        )}
                      </div>

                      <div className="rn-rm-card__progress">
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

                      <div className="rn-rm-card__meta">
                        {stage.endDate && (
                          <span
                            className={`rn-mono-note ${
                              overdue ? 'rn-rm-text-danger' : ''
                            }`.trim()}
                          >
                            {stage.startDate ? `${stage.startDate.slice(5)} → ` : ''}
                            {stage.endDate.slice(5)}
                          </span>
                        )}

                        {linkedTasks.length > 0 && (
                          <span className="rn-mono-note">
                            {linkedTasks.filter((t) => t.completed).length}/
                            {linkedTasks.length} tasks
                          </span>
                        )}

                        {stage.dependencyIds.length > 0 && (
                          <span className="rn-mono-note">
                            ↳ {stage.dependencyIds.length}
                          </span>
                        )}

                        {stage.noteIds.length > 0 && (
                          <span className="rn-mono-note">
                            [[{stage.noteIds.length}]]
                          </span>
                        )}

                        <span className="rn-rm-card__kb-moves">
                          {orderedStatuses[colIndex - 1] && (
                            <button
                              type="button"
                              className="rn-tree__quick-btn"
                              aria-label={`Move to ${orderedStatuses[colIndex - 1]!.name}`}
                              title={`Move to ${orderedStatuses[colIndex - 1]!.name} (⌥←)`}
                              onClick={(e) => {
                                e.stopPropagation()
                                onMoveStageToStatus(
                                  stage.id,
                                  orderedStatuses[colIndex - 1]!.id,
                                  null,
                                )
                              }}
                            >
                              ←
                            </button>
                          )}
                          {orderedStatuses[colIndex + 1] && (
                            <button
                              type="button"
                              className="rn-tree__quick-btn"
                              aria-label={`Move to ${orderedStatuses[colIndex + 1]!.name}`}
                              title={`Move to ${orderedStatuses[colIndex + 1]!.name} (⌥→)`}
                              onClick={(e) => {
                                e.stopPropagation()
                                onMoveStageToStatus(
                                  stage.id,
                                  orderedStatuses[colIndex + 1]!.id,
                                  null,
                                )
                              }}
                            >
                              →
                            </button>
                          )}
                        </span>
                      </div>
                    </article>
                  )
                })}
              </div>

              {/* Inline Add Stage Footer */}
              <form
                className="rn-rm-col__add"
                onSubmit={(e) => submitAddStage(e, status.id)}
              >
                <input
                  type="text"
                  value={columnDrafts[status.id] ?? ''}
                  onChange={(e) =>
                    setColumnDrafts((prev) => ({
                      ...prev,
                      [status.id]: e.target.value,
                    }))
                  }
                  placeholder="+ Add stage…"
                  aria-label={`Add stage to ${status.name}`}
                  className="rn-rm-col__add-input"
                />
              </form>
            </div>
          )
        })}

        {/* Add Custom Status Column */}
        <div className="rn-rm-col-adder">
          {addingColumn ? (
            <form className="rn-rm-col-adder__form" onSubmit={submitNewColumn}>
              <span className="rn-eyebrow">// NEW STATUS COLUMN</span>
              <input
                type="text"
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="Column name (e.g. Blocked, QA)…"
                aria-label="New status column name"
                className="rn-input rn-input--sm"
                autoFocus
              />
              <select
                value={newColKind}
                onChange={(e) =>
                  setNewColKind(e.target.value as RoadmapStatusKind)
                }
                aria-label="Column behavior"
                className="rn-select"
              >
                {STATUS_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
              <div className="rn-rm-inline-form">
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  disabled={!newColName.trim()}
                >
                  Create
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setAddingColumn(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <Button
              size="sm"
              variant="outline"
              leadingIcon={<Icon name="plus" size={13} />}
              onClick={() => setAddingColumn(true)}
            >
              Add status column
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}
