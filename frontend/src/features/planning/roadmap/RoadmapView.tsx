import { useMemo, useState, type FormEvent } from 'react'
import { useVisuals } from '../../../components/layout/AppShell'
import { Button } from '../../../components/primitives/Button'
import { Dialog } from '../../../components/primitives/Dialog'
import { EmptyState } from '../../../components/primitives/EmptyState'
import { addDays, systemTimezone, todayIn } from '../../../domain/dates'
import { RoadmapBoard } from './RoadmapBoard'
import { RoadmapList } from './RoadmapList'
import { RoadmapProgress } from './RoadmapProgress'
import { RoadmapSetup } from './RoadmapSetup'
import { RoadmapTimeline } from './RoadmapTimeline'
import { StageDetails } from './StageDetails'
import { computeRoadmapProgress, isStageCompleted } from './templates'
import type {
  RoadmapDocument,
  RoadmapMilestone,
  RoadmapScale,
  RoadmapStage,
  RoadmapStatus,
  RoadmapStatusKind,
  RoadmapTemplate,
  RoadmapViewMode,
  RoadmapViewProps,
} from './types'
import './roadmap.css'

const VIEW_TABS: Array<{ id: RoadmapViewMode; label: string }> = [
  { id: 'timeline', label: 'Timeline' },
  { id: 'board', label: 'Board' },
  { id: 'list', label: 'List' },
  { id: 'progress', label: 'Progress' },
]

function uid(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`
}

export function RoadmapView({
  roadmap,
  tasks = [],
  notes = [],
  state = 'ready',
  todayDate,
  initialMode,
  customTemplates = [],
  coverArtwork,
  onChange,
  onOpenNote,
  onOpenTask,
  onAttachFile,
  onAddAttachment,
  onOpenAttachment,
  onToggleTask,
  onCreateLinkedTask,
  onOpenCalendarDate,
  onSaveCustomTemplate,
  onDeleteCustomTemplate,
  onGenerateWithAI,
  onBack,
  onRetry,
}: RoadmapViewProps) {
  const { Artwork, Icon } = useVisuals()
  const effectiveToday = useMemo(() => todayDate ?? todayIn(systemTimezone()), [todayDate])

  const [mode, setMode] = useState<RoadmapViewMode>(initialMode ?? roadmap.defaultView ?? 'timeline')
  const [selectedStageId, setSelectedStageId] = useState<string | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const [setupInitialTab, setSetupInitialTab] = useState<'choose' | 'save'>('choose')
  const [localSavedTemplates, setLocalSavedTemplates] = useState<RoadmapTemplate[]>([])
  const [msDialogOpen, setMsDialogOpen] = useState(false)
  const [msTitle, setMsTitle] = useState('')
  const [msDate, setMsDate] = useState(addDays(effectiveToday, 14))
  const [msStageId, setMsStageId] = useState('')

  const scale: RoadmapScale = roadmap.scale ?? 'month'
  const mergedCustomTemplates = useMemo(
    () => [...customTemplates, ...localSavedTemplates],
    [customTemplates, localSavedTemplates],
  )

  const overallProgress = useMemo(() => computeRoadmapProgress(roadmap, tasks), [roadmap, tasks])

  const selectedStage = useMemo(
    () => roadmap.stages.find((s) => s.id === selectedStageId) ?? null,
    [roadmap.stages, selectedStageId],
  )

  if (state !== 'ready') {
    return (
      <div className="rn-page">
        <EmptyState
          mode={state}
          indexTag={
            state === 'error'
              ? '// ROADMAP STORAGE FAULT'
              : state === 'loading'
                ? '// LOADING ROADMAP STAGES'
                : '// 07 ROADMAP'
          }
          title={
            state === 'error'
              ? 'Could not load Roadmap stages and dependencies'
              : 'Start a structured visual roadmap'
          }
          description={
            state === 'error'
              ? 'Retry reading roadmap tables (`roadmap_stages`, `roadmap_dependencies`, `roadmap_milestones`) from local SQLite.'
              : 'Choose one of the 7 built-in templates or draft a 90-day roadmap with your local AI agent.'
          }
          artwork={coverArtwork ?? <Artwork variant="empty" />}
          primaryAction={
            state === 'error' ? (
              <Button variant="primary" onClick={onRetry}>
                Retry
              </Button>
            ) : (
              <Button
                variant="primary"
                leadingIcon={<Icon name="plus" size={14} />}
                onClick={() => {
                  setSetupInitialTab('choose')
                  setSetupOpen(true)
                }}
              >
                Choose template
              </Button>
            )
          }
          secondaryAction={
            state === 'empty' && onGenerateWithAI ? (
              <Button
                variant="outline"
                leadingIcon={<Icon name="ai" size={13} />}
                onClick={() =>
                  onGenerateWithAI(
                    'Create a 90-day roadmap broken into weekly phases, milestones, and linked practice tasks.',
                  )
                }
              >
                Draft with AI
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  const commit = (patch: Partial<RoadmapDocument>) => {
    onChange({
      ...roadmap,
      ...patch,
      updatedAt: new Date().toISOString(),
    })
  }

  const updateStage = (stageId: string, patch: Partial<RoadmapStage>) => {
    commit({
      stages: roadmap.stages.map((s) => (s.id === stageId ? { ...s, ...patch } : s)),
    })
  }

  const toggleStageDone = (stageId: string) => {
    const target = roadmap.stages.find((s) => s.id === stageId)
    if (!target) return
    const currentlyDone = isStageCompleted(target, roadmap.statuses)
    const doneStatus = roadmap.statuses.find((s) => s.kind === 'done')
    const activeStatus = roadmap.statuses.find((s) => s.kind === 'active') ?? roadmap.statuses[0]

    if (currentlyDone) {
      updateStage(stageId, {
        statusId: activeStatus?.id ?? target.statusId,
        completedAt: null,
        progress: target.progress === 100 ? 50 : target.progress,
      })
    } else {
      updateStage(stageId, {
        statusId: doneStatus?.id ?? target.statusId,
        completedAt: new Date().toISOString(),
        progress: 100,
      })
    }
  }

  const addStage = (parentId: string | null, options?: { statusId?: string; title?: string }) => {
    const defaultStatus =
      (options?.statusId
        ? roadmap.statuses.find((s) => s.id === options.statusId)
        : (roadmap.statuses.find((s) => s.kind === 'active') ?? roadmap.statuses[0])) ?? roadmap.statuses[0]

    const maxOrder = roadmap.stages.reduce((max, s) => Math.max(max, s.order), 0)
    const parentStage = parentId ? roadmap.stages.find((s) => s.id === parentId) : null
    const start = parentStage?.startDate ?? effectiveToday
    const end = addDays(start, parentId ? 10 : 21)

    const created: RoadmapStage = {
      id: uid('stage'),
      roadmapId: roadmap.id,
      parentId,
      title:
        options?.title?.trim() ||
        (parentId
          ? 'New sub-stage'
          : `Phase ${String(roadmap.stages.filter((s) => s.parentId === null).length + 1).padStart(
              2,
              '0',
            )} — Untitled`),
      description: '',
      statusId: defaultStatus?.id ?? 'backlog',
      priority: 'medium',
      startDate: start,
      endDate: end,
      completedAt: defaultStatus?.kind === 'done' ? new Date().toISOString() : null,
      progress: defaultStatus?.kind === 'done' ? 100 : 0,
      order: maxOrder + 1,
      taskIds: [],
      noteIds: [],
      dependencyIds: [],
      tags: [],
    }

    commit({ stages: [...roadmap.stages, created] })
    setSelectedStageId(created.id)
  }

  const moveStageOrder = (stageId: string, direction: -1 | 1) => {
    const current = roadmap.stages.find((s) => s.id === stageId)
    if (!current) return
    const siblings = roadmap.stages
      .filter((s) => s.parentId === current.parentId)
      .sort((a, b) => a.order - b.order)
    const idx = siblings.findIndex((s) => s.id === stageId)
    const swapTarget = siblings[idx + direction]
    if (!swapTarget) return

    commit({
      stages: roadmap.stages.map((s) => {
        if (s.id === current.id) return { ...s, order: swapTarget.order }
        if (s.id === swapTarget.id) return { ...s, order: current.order }
        return s
      }),
    })
  }

  const moveStageToStatus = (
    stageId: string,
    targetStatusId: string,
    beforeStageId: string | null = null,
  ) => {
    const statusObj = roadmap.statuses.find((s) => s.id === targetStatusId)
    const isDone = statusObj?.kind === 'done'
    const ordered = [...roadmap.stages].sort((a, b) => a.order - b.order)
    const moving = ordered.find((s) => s.id === stageId)
    if (!moving) return

    const without = ordered.filter((s) => s.id !== stageId)
    const updatedMoving: RoadmapStage = {
      ...moving,
      statusId: targetStatusId,
      completedAt: isDone ? (moving.completedAt ?? new Date().toISOString()) : null,
      progress: isDone ? 100 : moving.progress === 100 ? 60 : moving.progress,
    }

    let insertIdx = without.length
    if (beforeStageId) {
      const foundIdx = without.findIndex((s) => s.id === beforeStageId)
      if (foundIdx >= 0) insertIdx = foundIdx
    }
    without.splice(insertIdx, 0, updatedMoving)

    commit({
      stages: without.map((st, idx) => ({ ...st, order: idx + 1 })),
    })
  }

  const deleteStage = (stageId: string) => {
    const idsToRemove = new Set<string>([stageId])
    roadmap.stages.filter((s) => s.parentId === stageId).forEach((child) => idsToRemove.add(child.id))

    commit({
      stages: roadmap.stages
        .filter((s) => !idsToRemove.has(s.id))
        .map((s) => ({
          ...s,
          dependencyIds: s.dependencyIds.filter((d) => !idsToRemove.has(d)),
        })),
      milestones: roadmap.milestones.map((m) =>
        m.stageId && idsToRemove.has(m.stageId) ? { ...m, stageId: null } : m,
      ),
    })

    if (selectedStageId && idsToRemove.has(selectedStageId)) {
      setSelectedStageId(null)
    }
  }

  const addStatusColumn = (name: string, kind: RoadmapStatusKind) => {
    const maxOrder = roadmap.statuses.reduce((m, s) => Math.max(m, s.order), 0)
    const created: RoadmapStatus = {
      id: uid('status'),
      roadmapId: roadmap.id,
      name,
      kind,
      order: maxOrder + 1,
    }
    commit({ statuses: [...roadmap.statuses, created] })
  }

  const updateStatusColumn = (statusId: string, patch: Partial<RoadmapStatus>) => {
    commit({
      statuses: roadmap.statuses.map((s) => (s.id === statusId ? { ...s, ...patch } : s)),
    })
  }

  const deleteStatusColumn = (statusId: string) => {
    if (roadmap.statuses.length <= 1) return
    const fallback = roadmap.statuses.find((s) => s.id !== statusId)
    if (!fallback) return
    commit({
      statuses: roadmap.statuses.filter((s) => s.id !== statusId),
      stages: roadmap.stages.map((st) => (st.statusId === statusId ? { ...st, statusId: fallback.id } : st)),
    })
  }

  const createMilestone = (draft: { title: string; targetDate: string; stageId: string | null }) => {
    const created: RoadmapMilestone = {
      id: uid('ms'),
      roadmapId: roadmap.id,
      title: draft.title,
      targetDate: draft.targetDate,
      completedAt: null,
      stageId: draft.stageId,
    }
    commit({ milestones: [...roadmap.milestones, created] })
  }

  const toggleMilestone = (milestoneId: string) => {
    commit({
      milestones: roadmap.milestones.map((m) =>
        m.id === milestoneId
          ? {
              ...m,
              completedAt: m.completedAt ? null : new Date().toISOString(),
            }
          : m,
      ),
    })
  }

  const deleteMilestone = (milestoneId: string) => {
    commit({
      milestones: roadmap.milestones.filter((m) => m.id !== milestoneId),
    })
  }

  const handleMilestoneDialogSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!msTitle.trim() || !msDate) return
    createMilestone({
      title: msTitle.trim(),
      targetDate: msDate,
      stageId: msStageId || null,
    })
    setMsTitle('')
    setMsDialogOpen(false)
  }

  const handleSaveCustomTemplate = (tpl: RoadmapTemplate) => {
    if (onSaveCustomTemplate) onSaveCustomTemplate(tpl)
    else setLocalSavedTemplates((prev) => [...prev, tpl])
  }

  return (
    <div className="rn-page rn-rm-view">
      {/* Top Header */}
      <header className="rn-rm-header">
        <div className="rn-rm-header__left">
          <div className="rn-rm-header__crumbs">
            {onBack && (
              <button type="button" className="rn-rm-back-btn" onClick={onBack}>
                <Icon name="chevron-left" size={13} />
                <span>Planning</span>
              </button>
            )}
            <span className="rn-eyebrow">
              // 07 ROADMAP · {roadmap.stages.length} {roadmap.stages.length === 1 ? 'STAGE' : 'STAGES'} ·{' '}
              {roadmap.milestones.length} {roadmap.milestones.length === 1 ? 'MILESTONE' : 'MILESTONES'}
            </span>
          </div>

          <div className="rn-rm-header__title-row">
            <input
              type="text"
              value={roadmap.title}
              onChange={(e) => commit({ title: e.target.value })}
              aria-label="Roadmap title"
              className="rn-rm-header__title-input"
            />
            <div className="rn-rm-header__pct" title="Overall roadmap completion">
              <span className="rn-rm-header__pct-num">{overallProgress}%</span>
              <div className="rn-rm-meter rn-rm-meter--head" aria-hidden="true">
                <span className="rn-rm-meter__fill" style={{ width: `${overallProgress}%` }} />
              </div>
            </div>
          </div>
        </div>

        <div className="rn-rm-header__actions">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setSetupInitialTab('choose')
              setSetupOpen(true)
            }}
          >
            Templates
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setSetupInitialTab('save')
              setSetupOpen(true)
            }}
          >
            Save as template
          </Button>

          {onGenerateWithAI && (
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Icon name="ai" size={13} />}
              onClick={() => onGenerateWithAI(roadmap.title)}
            >
              AI Draft
            </Button>
          )}

          <Button
            size="sm"
            variant="primary"
            leadingIcon={<Icon name="plus" size={13} />}
            onClick={() => addStage(null)}
          >
            New stage
          </Button>
        </div>
      </header>

      {coverArtwork && (
        <div className="rn-rm-cover" data-visual-slot="roadmap-cover">
          {coverArtwork}
        </div>
      )}

      {/* View Switcher Bar: Timeline · Board · List · Progress */}
      <nav className="rn-rm-mode-bar" aria-label="Roadmap views">
        <div className="rn-rm-mode-tabs" role="tablist">
          {VIEW_TABS.map((tab) => {
            const active = mode === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`rn-rm-mode-tab ${active ? 'is-active' : ''}`.trim()}
                onClick={() => {
                  setMode(tab.id)
                  commit({ defaultView: tab.id })
                }}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        <button type="button" className="rn-link-btn" onClick={() => setMsDialogOpen(true)}>
          ◇ Add milestone
        </button>
      </nav>

      {/* Main Stage + Optional 340px StageDetails Inspector */}
      <div className={`rn-rm-workspace ${selectedStage ? 'has-details' : ''}`.trim()}>
        <div className="rn-rm-workspace__main">
          {mode === 'timeline' && (
            <RoadmapTimeline
              roadmap={roadmap}
              tasks={tasks}
              todayDate={effectiveToday}
              scale={scale}
              selectedStageId={selectedStageId}
              onScaleChange={(nextScale) => commit({ scale: nextScale })}
              onSelectStage={setSelectedStageId}
              onUpdateStage={updateStage}
              onToggleStageDone={toggleStageDone}
              onAddStage={(parentId) => addStage(parentId)}
              onToggleMilestone={toggleMilestone}
              onRequestNewMilestone={() => setMsDialogOpen(true)}
            />
          )}

          {mode === 'board' && (
            <RoadmapBoard
              roadmap={roadmap}
              tasks={tasks}
              todayDate={effectiveToday}
              selectedStageId={selectedStageId}
              onSelectStage={setSelectedStageId}
              onMoveStageToStatus={moveStageToStatus}
              onAddStageInStatus={(statusId, title) => addStage(null, { statusId, title })}
              onAddStatusColumn={addStatusColumn}
              onUpdateStatusColumn={updateStatusColumn}
              onDeleteStatusColumn={deleteStatusColumn}
            />
          )}

          {mode === 'list' && (
            <RoadmapList
              roadmap={roadmap}
              tasks={tasks}
              notes={notes}
              todayDate={effectiveToday}
              selectedStageId={selectedStageId}
              onSelectStage={setSelectedStageId}
              onToggleStageDone={toggleStageDone}
              onAddStage={(parentId) => addStage(parentId)}
              onMoveStageOrder={moveStageOrder}
              onToggleMilestone={toggleMilestone}
              onDeleteMilestone={deleteMilestone}
              onRequestNewMilestone={() => setMsDialogOpen(true)}
              onOpenNote={onOpenNote}
              onOpenCalendarDate={onOpenCalendarDate}
            />
          )}

          {mode === 'progress' && (
            <RoadmapProgress
              roadmap={roadmap}
              tasks={tasks}
              todayDate={effectiveToday}
              onSelectStage={setSelectedStageId}
              onToggleMilestone={toggleMilestone}
              onOpenCalendarDate={onOpenCalendarDate}
            />
          )}
        </div>

        {selectedStage && (
          <StageDetails
            key={selectedStage.id}
            roadmap={roadmap}
            stage={selectedStage}
            tasks={tasks}
            notes={notes}
            todayDate={effectiveToday}
            onUpdateStage={updateStage}
            onAddSubStage={(parentId) => addStage(parentId)}
            onMoveStageOrder={moveStageOrder}
            onDeleteStage={deleteStage}
            onCreateMilestone={(draft) => createMilestone(draft)}
            onToggleMilestone={toggleMilestone}
            onDeleteMilestone={deleteMilestone}
            onOpenNote={onOpenNote}
            onOpenTask={onOpenTask}
            onAttachFile={onAttachFile}
            onAddAttachment={onAddAttachment}
            onOpenAttachment={onOpenAttachment}
            onToggleTask={onToggleTask}
            onCreateLinkedTask={onCreateLinkedTask}
            onOpenCalendarDate={onOpenCalendarDate}
            onClose={() => setSelectedStageId(null)}
          />
        )}
      </div>

      {/* Templates & Save-as-Template Dialog */}
      <Dialog
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
        title="Roadmap Templates"
        subtitle="Start from any of the 7 structured templates or save your current roadmap for reuse."
        maxWidth={780}
      >
        <RoadmapSetup
          todayDate={effectiveToday}
          spaceId={roadmap.spaceId}
          currentRoadmap={roadmap}
          customTemplates={mergedCustomTemplates}
          initialTab={setupInitialTab}
          onApplyRoadmap={(next) => {
            onChange(next)
            setSelectedStageId(null)
            setSetupOpen(false)
          }}
          onSaveCustomTemplate={handleSaveCustomTemplate}
          onDeleteCustomTemplate={onDeleteCustomTemplate}
          onCancel={() => setSetupOpen(false)}
        />
      </Dialog>

      {/* New Milestone Dialog */}
      <Dialog
        open={msDialogOpen}
        onClose={() => setMsDialogOpen(false)}
        title="New Milestone"
        subtitle="Diamond checkpoints appear on Timeline, List, Progress, and optionally notify before due."
        maxWidth={460}
        footer={
          <>
            <Button variant="ghost" onClick={() => setMsDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!msTitle.trim() || !msDate}
              onClick={handleMilestoneDialogSubmit}
            >
              Add milestone
            </Button>
          </>
        }
      >
        <form className="rn-form-grid" onSubmit={handleMilestoneDialogSubmit}>
          <label className="rn-field">
            <span>Milestone title</span>
            <input
              type="text"
              value={msTitle}
              onChange={(e) => setMsTitle(e.target.value)}
              placeholder="e.g. First release, Public beta…"
              className="rn-input"
              autoFocus
              required
            />
          </label>

          <div className="rn-field-row">
            <label className="rn-field">
              <span>Target date</span>
              <input
                type="date"
                value={msDate}
                onChange={(e) => setMsDate(e.target.value)}
                className="rn-input"
                required
              />
            </label>

            <label className="rn-field">
              <span>Linked stage (optional)</span>
              <select value={msStageId} onChange={(e) => setMsStageId(e.target.value)} className="rn-select">
                <option value="">Roadmap-wide</option>
                {roadmap.stages
                  .filter((s) => s.parentId === null)
                  .map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.title}
                    </option>
                  ))}
              </select>
            </label>
          </div>
        </form>
      </Dialog>
    </div>
  )
}
