import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useVisuals } from '../../../components/layout/AppShell'
import { Button } from '../../../components/primitives/Button'
import { IconButton } from '../../../components/primitives/IconButton'
import {
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
} from '../../../components/primitives/Menu'
import type {
  NoteAttachment,
  NoteDocument,
  TaskItem,
  TaskPriority,
} from '../../../design/types'
import { matchesQuery } from '../../../domain/text'
import { DateInput } from './DateInput'
import { Milestone } from './Milestone'
import {
  computeStageProgress,
  isStageOverdue,
  wouldCreateDependencyCycle,
} from './templates'
import type {
  RoadmapDocument,
  RoadmapViewProps,
  RoadmapMilestone,
  RoadmapStage,
} from './types'

const PRIORITY_OPTIONS: Array<{ id: TaskPriority; label: string }> = [
  { id: 'urgent', label: 'P1 · Urgent' },
  { id: 'high', label: 'P2 · High' },
  { id: 'medium', label: 'P3 · Medium' },
  { id: 'low', label: 'P4 · Low' },
  { id: 'none', label: 'None' },
]

export interface StageDetailsProps {
  roadmap: RoadmapDocument
  stage: RoadmapStage
  tasks: TaskItem[]
  notes: NoteDocument[]
  todayDate: string
  stageIndexLabel?: string
  onUpdateStage: (stageId: string, patch: Partial<RoadmapStage>) => void
  onAddSubStage: (parentStageId: string) => void
  onMoveStageOrder: (stageId: string, direction: -1 | 1) => void
  onDeleteStage: (stageId: string) => void
  onCreateMilestone: (draft: {
    title: string
    targetDate: string
    stageId: string
  }) => void
  onToggleMilestone: (milestoneId: string) => void
  onDeleteMilestone: (milestoneId: string) => void
  onOpenNote?: (noteId: string) => void
  onOpenTask?: (taskId: string) => void
  onAttachFile?: RoadmapViewProps['onAttachFile']
  onOpenAttachment?: RoadmapViewProps['onOpenAttachment']
  onAddAttachment?: RoadmapViewProps['onAddAttachment']
  onToggleTask?: (taskId: string) => void
  onCreateLinkedTask?: RoadmapViewProps['onCreateLinkedTask']
  onOpenCalendarDate?: (date: string) => void
  onClose: () => void
}

export function StageDetails({
  roadmap,
  stage,
  tasks,
  notes,
  todayDate,
  stageIndexLabel,
  onUpdateStage,
  onAddSubStage,
  onMoveStageOrder,
  onDeleteStage,
  onCreateMilestone,
  onToggleMilestone,
  onDeleteMilestone,
  onOpenNote,
  onOpenTask,
  onAttachFile,
  onOpenAttachment,
  onAddAttachment,
  onToggleTask,
  onCreateLinkedTask,
  onOpenCalendarDate,
  onClose,
}: StageDetailsProps) {
  const { Icon } = useVisuals()
  const [creatingTask, setCreatingTask] = useState(false)
  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [noteQuery, setNoteQuery] = useState('')
  const [notePickerOpen, setNotePickerOpen] = useState(false)
  const [taskPickerOpen, setTaskPickerOpen] = useState(false)
  const [depCandidateId, setDepCandidateId] = useState('')
  const [depError, setDepError] = useState<string | null>(null)
  const [tagDraft, setTagDraft] = useState('')
  const [attaching, setAttaching] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [msTitle, setMsTitle] = useState('')
  const [msDate, setMsDate] = useState(stage.endDate ?? todayDate)
  const [addingMilestone, setAddingMilestone] = useState(false)

  useEffect(() => {
    setDepError(null)
    setDepCandidateId('')
    setMsDate(stage.endDate ?? todayDate)
  }, [stage.id, stage.endDate, todayDate])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const computedProgress = useMemo(
    () =>
      computeStageProgress(stage, roadmap.stages, tasks, roadmap.statuses),
    [roadmap.stages, roadmap.statuses, stage, tasks],
  )

  const childStages = useMemo(
    () => roadmap.stages.filter((s) => s.parentId === stage.id),
    [roadmap.stages, stage.id],
  )

  const linkedTasks = useMemo(
    () => tasks.filter((t) => stage.taskIds.includes(t.id)),
    [stage.taskIds, tasks],
  )

  const unlinkedTasks = useMemo(
    () => tasks.filter((t) => !stage.taskIds.includes(t.id)).slice(0, 12),
    [stage.taskIds, tasks],
  )

  const linkedNotes = useMemo(
    () => notes.filter((n) => !n.trashed && stage.noteIds.includes(n.id)),
    [notes, stage.noteIds],
  )

  const candidateNotes = useMemo(
    () =>
      notes
        .filter((n) => !n.trashed && !stage.noteIds.includes(n.id))
        .filter((n) => matchesQuery(`${n.title} ${n.tags.join(' ')}`, noteQuery))
        .slice(0, 8),
    [noteQuery, notes, stage.noteIds],
  )

  const stageMilestones = useMemo<RoadmapMilestone[]>(
    () => roadmap.milestones.filter((m) => m.stageId === stage.id),
    [roadmap.milestones, stage.id],
  )

  const parentStage = stage.parentId
    ? roadmap.stages.find((s) => s.id === stage.parentId)
    : null

  const isAutoProgress = linkedTasks.length > 0 || childStages.length > 0
  const overdue = isStageOverdue(stage, roadmap.statuses, todayDate)

  const handleStatusChange = (nextStatusId: string) => {
    const nextStatus = roadmap.statuses.find((s) => s.id === nextStatusId)
    const done = nextStatus?.kind === 'done'
    onUpdateStage(stage.id, {
      statusId: nextStatusId,
      completedAt: done ? stage.completedAt ?? new Date().toISOString() : null,
      progress: done ? 100 : stage.progress === 100 ? 60 : stage.progress,
    })
  }

  const handleAddDependency = () => {
    if (!depCandidateId) return
    if (stage.dependencyIds.includes(depCandidateId)) {
      setDepCandidateId('')
      return
    }
    if (wouldCreateDependencyCycle(roadmap.stages, stage.id, depCandidateId)) {
      const targetName =
        roadmap.stages.find((s) => s.id === depCandidateId)?.title ?? 'stage'
      setDepError(
        `Circular dependency blocked: "${targetName}" already depends directly or indirectly on "${stage.title}".`,
      )
      return
    }
    setDepError(null)
    onUpdateStage(stage.id, {
      dependencyIds: [...stage.dependencyIds, depCandidateId],
    })
    setDepCandidateId('')
  }

  const handleCreateTaskSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const clean = newTaskTitle.trim()
    if (!clean || creatingTask || !onCreateLinkedTask) return
    setCreatingTask(true)
    try {
      if (await onCreateLinkedTask(stage.id, clean)) setNewTaskTitle('')
    } finally {
      setCreatingTask(false)
    }
  }

  const handleAddTagSubmit = (event: FormEvent) => {
    event.preventDefault()
    const clean = tagDraft.replace(/^#/, '').trim().toLowerCase()
    if (!clean || stage.tags.includes(clean)) {
      setTagDraft('')
      return
    }
    onUpdateStage(stage.id, { tags: [...stage.tags, clean] })
    setTagDraft('')
  }

  const handleAttach = async (file: File | undefined) => {
    if (!file || !onAttachFile || attaching) return
    setAttaching(true)
    try {
      const stored = await onAttachFile(file)
      if (stored) onAddAttachment?.(stage.id, stored)
    } finally {
      setAttaching(false)
    }
  }

  const handleAddMilestoneSubmit = (event: FormEvent) => {
    event.preventDefault()
    const clean = msTitle.trim()
    if (!clean || !msDate) return
    onCreateMilestone({
      title: clean,
      targetDate: msDate,
      stageId: stage.id,
    })
    setMsTitle('')
    setAddingMilestone(false)
  }

  return (
    <>
      <div
        className="rn-rm-details-backdrop"
        aria-hidden="true"
        onClick={onClose}
      />
      <aside className="rn-rm-details" aria-label="Stage details">
        {/* Header */}
        <header className="rn-rm-details__head">
          <div className="rn-rm-details__eyebrow-wrap">
            <span className="rn-eyebrow">
              {stageIndexLabel ?? (parentStage ? '// SUB-STAGE' : '// STAGE')}
            </span>
            {parentStage && (
              <span className="rn-rm-details__parent">
                in {parentStage.title}
              </span>
            )}
          </div>

          <div className="rn-rm-details__actions">
            <Menu
              label="Stage actions"
              align="end"
              width={215}
              triggerClassName="rn-icon-btn rn-icon-btn--sm rn-icon-btn--ghost"
              trigger={<Icon name="more" size={14} />}
            >
              {(close) => (
                <>
                  <MenuLabel>Stage Operations</MenuLabel>
                  {stage.parentId === null && (
                    <MenuItem
                      icon={<Icon name="plus" size={13} />}
                      title="Add sub-stage"
                      onSelect={() => {
                        onAddSubStage(stage.id)
                        close()
                      }}
                    />
                  )}
                  <MenuItem
                    icon={<Icon name="goals" size={13} />}
                    title="Add milestone for stage"
                    onSelect={() => {
                      setAddingMilestone(true)
                      close()
                    }}
                  />
                  <MenuItem
                    title="Move stage earlier"
                    shortcut={['⌥', '↑']}
                    onSelect={() => {
                      onMoveStageOrder(stage.id, -1)
                      close()
                    }}
                  />
                  <MenuItem
                    title="Move stage later"
                    shortcut={['⌥', '↓']}
                    onSelect={() => {
                      onMoveStageOrder(stage.id, 1)
                      close()
                    }}
                  />
                  <MenuSeparator />
                  <MenuItem
                    icon={<Icon name="trash" size={13} />}
                    title="Delete stage"
                    danger
                    onSelect={() => {
                      onDeleteStage(stage.id)
                      close()
                    }}
                  />
                </>
              )}
            </Menu>

            <IconButton
              size="sm"
              label="Close stage details (Escape)"
              onClick={onClose}
            >
              <Icon name="close" size={14} />
            </IconButton>
          </div>
        </header>

        <div className="rn-rm-details__scroll">
          {/* Editable Title */}
          <input
            type="text"
            value={stage.title}
            onChange={(e) => onUpdateStage(stage.id, { title: e.target.value })}
            aria-label="Stage title"
            placeholder="Stage title…"
            className="rn-rm-details__title-input"
          />

          {/* Properties Grid */}
          <div className="rn-rm-props">
            <label className="rn-rm-prop-row">
              <span className="rn-rm-prop-row__label">Status</span>
              <select
                value={stage.statusId}
                onChange={(e) => handleStatusChange(e.target.value)}
                className="rn-select rn-rm-prop-row__control"
              >
                {[...roadmap.statuses]
                  .sort((a, b) => a.order - b.order)
                  .map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
              </select>
            </label>

            <label className="rn-rm-prop-row">
              <span className="rn-rm-prop-row__label">Priority</span>
              <select
                value={stage.priority}
                onChange={(e) =>
                  onUpdateStage(stage.id, {
                    priority: e.target.value as TaskPriority,
                  })
                }
                className="rn-select rn-rm-prop-row__control"
              >
                {PRIORITY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="rn-rm-prop-row">
              <span className="rn-rm-prop-row__label">Start</span>
              <DateInput
                value={stage.startDate}
                onCommit={(startDate) =>
                  onUpdateStage(stage.id, {
                    startDate,
                    ...(startDate && stage.endDate && stage.endDate < startDate && { endDate: startDate }),
                  })
                }
                className="rn-input rn-input--sm rn-rm-prop-row__control"
              />
            </label>

            <div className="rn-rm-prop-row">
              <span className="rn-rm-prop-row__label">Deadline</span>
              <div className="rn-rm-prop-row__inline">
                <DateInput
                  value={stage.endDate}
                  aria-label="Stage deadline"
                  onCommit={(endDate) =>
                    onUpdateStage(stage.id, {
                      endDate,
                      ...(endDate && stage.startDate && stage.startDate > endDate && { startDate: endDate }),
                    })
                  }
                  className="rn-input rn-input--sm"
                />
                {stage.endDate && onOpenCalendarDate && (
                  <button
                    type="button"
                    className="rn-link-btn"
                    title="Open deadline in Calendar"
                    onClick={() => onOpenCalendarDate(stage.endDate!)}
                  >
                    Cal
                  </button>
                )}
              </div>
            </div>

            {overdue && (
              <div className="rn-rm-overdue-note" role="status">
                Overdue — target deadline ({stage.endDate}) has passed.
              </div>
            )}

            <div className="rn-rm-prop-row rn-rm-prop-row--stack">
              <div className="rn-rm-prop-row__top">
                <span className="rn-rm-prop-row__label">Progress</span>
                <span className="rn-mono-note">
                  {computedProgress}%
                  {isAutoProgress ? ' · Auto' : ''}
                </span>
              </div>
              <div className="rn-rm-meter" aria-hidden="true">
                <span
                  className={`rn-rm-meter__fill ${overdue ? 'is-overdue' : ''}`.trim()}
                  style={{ width: `${computedProgress}%` }}
                />
              </div>
              {!isAutoProgress && (
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={stage.progress}
                  aria-label="Manual stage completion percentage"
                  onChange={(e) =>
                    onUpdateStage(stage.id, {
                      progress: Number(e.target.value),
                    })
                  }
                  className="rn-rm-range"
                />
              )}
            </div>
          </div>

          {/* Description */}
          <section className="rn-rm-detail-sec" aria-label="Stage description">
            <span className="rn-eyebrow">// DESCRIPTION</span>
            <textarea
              rows={3}
              value={stage.description}
              onChange={(e) =>
                onUpdateStage(stage.id, { description: e.target.value })
              }
              placeholder="Markdown stage notes, scope, acceptance criteria…"
              aria-label="Stage Markdown description"
              className="rn-rm-details__textarea"
            />
          </section>

          {/* Linked Tasks */}
          <section className="rn-rm-detail-sec" aria-label="Stage tasks">
            <div className="rn-rm-detail-sec__head">
              <span className="rn-eyebrow">
                // TASKS ({linkedTasks.filter((t) => t.completed).length}/
                {linkedTasks.length})
              </span>
              {unlinkedTasks.length > 0 && (
                <button
                  type="button"
                  className="rn-link-btn"
                  onClick={() => setTaskPickerOpen((v) => !v)}
                >
                  {taskPickerOpen ? 'Done' : '+ Link existing'}
                </button>
              )}
            </div>

            {linkedTasks.length > 0 && (
              <div className="rn-rm-checklist">
                {linkedTasks.map((task) => (
                  <div
                    key={task.id}
                    className={`rn-rm-checklist__row ${
                      task.completed ? 'is-done' : ''
                    }`.trim()}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={task.completed}
                      aria-label={`Toggle "${task.title}"`}
                      className={`rn-checkbox rn-checkbox--sm ${
                        task.completed ? 'is-checked' : ''
                      }`.trim()}
                      onClick={() => onToggleTask?.(task.id)}
                    >
                      {task.completed && <Icon name="check" size={10} />}
                    </button>

                    <button
                      type="button"
                      className="rn-rm-checklist__title"
                      onClick={() => onOpenTask?.(task.id)}
                    >
                      {task.title}
                    </button>

                    <button
                      type="button"
                      className="rn-tree__quick-btn"
                      aria-label={`Unlink task "${task.title}"`}
                      onClick={() =>
                        onUpdateStage(stage.id, {
                          taskIds: stage.taskIds.filter((id) => id !== task.id),
                        })
                      }
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}

            {taskPickerOpen && (
              <div className="rn-rm-inline-picker">
                {unlinkedTasks.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className="rn-rm-inline-picker__item"
                    onClick={() =>
                      onUpdateStage(stage.id, {
                        taskIds: [...stage.taskIds, t.id],
                      })
                    }
                  >
                    <span>+ {t.title}</span>
                    <span className="rn-mono-note">{t.bucket}</span>
                  </button>
                ))}
              </div>
            )}

            {onCreateLinkedTask && (
              <form className="rn-rm-inline-form" onSubmit={handleCreateTaskSubmit}>
                <input
                  type="text"
                  readOnly={creatingTask}
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="New task in Tasks inbox…"
                  aria-label="New task for this stage"
                  className="rn-input rn-input--sm"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  disabled={creatingTask || !newTaskTitle.trim()}
                >
                  Add
                </Button>
              </form>
            )}
          </section>

          {/* Dependencies */}
          <section className="rn-rm-detail-sec" aria-label="Stage dependencies">
            <span className="rn-eyebrow">
              // DEPENDENCIES ({stage.dependencyIds.length})
            </span>

            {stage.dependencyIds.length > 0 && (
              <div className="rn-rm-dep-list">
                {stage.dependencyIds.map((depId) => {
                  const depStage = roadmap.stages.find((s) => s.id === depId)
                  if (!depStage) return null
                  return (
                    <div key={depId} className="rn-rm-dep-item">
                      <span className="rn-rm-dep-item__glyph" aria-hidden="true">
                        ↳
                      </span>
                      <span className="rn-rm-dep-item__title">
                        {depStage.title}
                      </span>
                      <button
                        type="button"
                        className="rn-tree__quick-btn"
                        aria-label={`Remove dependency on "${depStage.title}"`}
                        onClick={() =>
                          onUpdateStage(stage.id, {
                            dependencyIds: stage.dependencyIds.filter(
                              (id) => id !== depId,
                            ),
                          })
                        }
                      >
                        ✕
                      </button>
                    </div>
                  )
                })}
              </div>
            )}

            <div className="rn-rm-inline-form">
              <select
                value={depCandidateId}
                onChange={(e) => {
                  setDepCandidateId(e.target.value)
                  setDepError(null)
                }}
                aria-label="Select prerequisite stage"
                className="rn-select"
              >
                <option value="">Depends on stage…</option>
                {roadmap.stages
                  .filter(
                    (s) =>
                      s.id !== stage.id && !stage.dependencyIds.includes(s.id),
                  )
                  .map((candidate) => {
                    const cyclic = wouldCreateDependencyCycle(
                      roadmap.stages,
                      stage.id,
                      candidate.id,
                    )
                    return (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.title}
                        {cyclic ? ' (Creates cycle)' : ''}
                      </option>
                    )
                  })}
              </select>
              <Button
                size="sm"
                variant="outline"
                disabled={!depCandidateId}
                onClick={handleAddDependency}
              >
                Link
              </Button>
            </div>

            {depError && (
              <div className="rn-rm-cycle-alert" role="alert">
                {depError}
              </div>
            )}
          </section>

          {/* Linked Notes */}
          <section className="rn-rm-detail-sec" aria-label="Linked notes">
            <div className="rn-rm-detail-sec__head">
              <span className="rn-eyebrow">
                // LINKED NOTES ({linkedNotes.length})
              </span>
              <button
                type="button"
                className="rn-link-btn"
                onClick={() => setNotePickerOpen((v) => !v)}
              >
                {notePickerOpen ? 'Done' : '+ Link [[Note]]'}
              </button>
            </div>

            {linkedNotes.length > 0 && (
              <div className="rn-rm-pill-list">
                {linkedNotes.map((note) => (
                  <span key={note.id} className="rn-rm-note-chip">
                    <button
                      type="button"
                      className="rn-wikilink-pill"
                      onClick={() => onOpenNote?.(note.id)}
                    >
                      [[{note.title}]]
                    </button>
                    <button
                      type="button"
                      className="rn-tag-chip__remove"
                      aria-label={`Unlink note "${note.title}"`}
                      onClick={() =>
                        onUpdateStage(stage.id, {
                          noteIds: stage.noteIds.filter((id) => id !== note.id),
                        })
                      }
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}

            {notePickerOpen && (
              <div className="rn-rm-inline-picker">
                <input
                  type="search"
                  value={noteQuery}
                  onChange={(e) => setNoteQuery(e.target.value)}
                  placeholder="Search vault notes…"
                  aria-label="Search vault notes to link"
                  className="rn-input rn-input--sm"
                />
                {candidateNotes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className="rn-rm-inline-picker__item"
                    onClick={() =>
                      onUpdateStage(stage.id, {
                        noteIds: [...stage.noteIds, n.id],
                      })
                    }
                  >
                    <span>[[{n.title}]]</span>
                    <span className="rn-mono-note">{n.updatedLabel}</span>
                  </button>
                ))}
                {candidateNotes.length === 0 && (
                  <span className="rn-mono-note">No matching unlinked notes.</span>
                )}
              </div>
            )}
          </section>

          {/* Stage Milestones */}
          <section className="rn-rm-detail-sec" aria-label="Stage milestones">
            <div className="rn-rm-detail-sec__head">
              <span className="rn-eyebrow">
                // MILESTONES ({stageMilestones.length})
              </span>
              <button
                type="button"
                className="rn-link-btn"
                onClick={() => setAddingMilestone((v) => !v)}
              >
                {addingMilestone ? 'Cancel' : '+ Milestone'}
              </button>
            </div>

            {stageMilestones.map((ms) => (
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

            {addingMilestone && (
              <form className="rn-rm-ms-form" onSubmit={handleAddMilestoneSubmit}>
                <input
                  type="text"
                  value={msTitle}
                  onChange={(e) => setMsTitle(e.target.value)}
                  placeholder="Milestone title…"
                  aria-label="Milestone title"
                  className="rn-input rn-input--sm"
                  autoFocus
                />
                <div className="rn-rm-inline-form">
                  <input
                    type="date"
                    value={msDate}
                    onChange={(e) => setMsDate(e.target.value)}
                    aria-label="Milestone target date"
                    className="rn-input rn-input--sm"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    disabled={!msTitle.trim() || !msDate}
                  >
                    Save
                  </Button>
                </div>
              </form>
            )}
          </section>

          {/* Tags & Attachments */}
          <section className="rn-rm-detail-sec" aria-label="Tags and attachments">
            <span className="rn-eyebrow">// TAGS & ATTACHMENTS</span>
            <div className="rn-rm-pill-list">
              {stage.tags.map((tag) => (
                <span key={tag} className="rn-tag-chip">
                  <span className="rn-tag-chip__label">#{tag}</span>
                  <button
                    type="button"
                    className="rn-tag-chip__remove"
                    aria-label={`Remove tag ${tag}`}
                    onClick={() =>
                      onUpdateStage(stage.id, {
                        tags: stage.tags.filter((t) => t !== tag),
                      })
                    }
                  >
                    ✕
                  </button>
                </span>
              ))}
              <form onSubmit={handleAddTagSubmit}>
                <input
                  type="text"
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  placeholder="+ tag"
                  aria-label="Add stage tag"
                  className="rn-tag-add-input"
                />
              </form>
            </div>

            {(stage.attachments ?? []).length > 0 && (
              <div className="rn-attachments">
                {(stage.attachments ?? []).map((att) => (
                  <div key={att.id} className="rn-attachment-item">
                    <Icon name="file" size={13} />
                    <button type="button" className="rn-link-btn" title={att.sizeLabel} onClick={() => onOpenAttachment?.(att.id)}>
                      {att.name}
                    </button>
                    <button
                      type="button"
                      className="rn-tag-chip__remove"
                      aria-label={`Remove attachment ${att.name}`}
                      onClick={() =>
                        onUpdateStage(stage.id, {
                          attachments: (stage.attachments ?? []).filter(
                            (a) => a.id !== att.id,
                          ),
                        })
                      }
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}

            {onAttachFile && (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  hidden
                  onChange={(e) => {
                    void handleAttach(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
                <button
                  type="button"
                  className="rn-link-btn"
                  disabled={attaching}
                  onClick={() => fileRef.current?.click()}
                >
                  + Add attachment
                </button>
              </>
            )}
          </section>
        </div>
      </aside>
    </>
  )
}
