import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { useVisuals } from '../../../components/layout/AppShell'
import { Button } from '../../../components/primitives/Button'
import type { TaskItem } from '../../../design/types'
import { addDays, addMonths, daysBetween } from '../../../domain/dates'
import {
  DependencyLines,
  type DependencyEdgeGeometry,
} from './DependencyLines'
import { Milestone } from './Milestone'
import {
  computeStageProgress,
  isStageCompleted,
  isStageOverdue,
} from './templates'
import type {
  RoadmapDocument,
  RoadmapScale,
  RoadmapStage,
} from './types'

const ROW_HEIGHT = 44
const SCALE_PX_PER_DAY: Record<RoadmapScale, number> = {
  day: 34,
  week: 15,
  month: 5.6,
  year: 2.25,
}

const SHORT_MONTHS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
]

function formatShortDay(isoDay: string): string {
  const monthIdx = Number(isoDay.slice(5, 7)) - 1
  const dayNum = Number(isoDay.slice(8, 10))
  return `${SHORT_MONTHS[monthIdx] ?? ''} ${dayNum}`
}

interface AxisTick {
  key: string
  leftPx: number
  label: string
  subLabel?: string
}

interface DragPreviewState {
  stageId: string
  mode: 'move' | 'resize-start' | 'resize-end'
  originClientX: number
  initialStart: string
  initialEnd: string
  previewStart: string
  previewEnd: string
}

export interface RoadmapTimelineProps {
  roadmap: RoadmapDocument
  tasks: TaskItem[]
  todayDate: string
  scale: RoadmapScale
  selectedStageId: string | null
  onScaleChange: (scale: RoadmapScale) => void
  onSelectStage: (stageId: string) => void
  onUpdateStage: (stageId: string, patch: Partial<RoadmapStage>) => void
  onToggleStageDone: (stageId: string) => void
  onAddStage: (parentId: string | null) => void
  onToggleMilestone: (milestoneId: string) => void
  onRequestNewMilestone: () => void
}

export function RoadmapTimeline({
  roadmap,
  tasks,
  todayDate,
  scale,
  selectedStageId,
  onScaleChange,
  onSelectStage,
  onUpdateStage,
  onToggleStageDone,
  onAddStage,
  onToggleMilestone,
  onRequestNewMilestone,
}: RoadmapTimelineProps) {
  const { Icon } = useVisuals()
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [collapsedParents, setCollapsedParents] = useState<
    Record<string, boolean>
  >({})
  const [drag, setDrag] = useState<DragPreviewState | null>(null)

  const pxPerDay = SCALE_PX_PER_DAY[scale]

  // Build hierarchical visible rows
  const visibleRows = useMemo(() => {
    const ordered = [...roadmap.stages].sort((a, b) => a.order - b.order)
    const roots = ordered.filter((s) => s.parentId === null)
    const rows: Array<{
      stage: RoadmapStage
      depth: 0 | 1
      hasChildren: boolean
      collapsed: boolean
    }> = []

    for (const root of roots) {
      const children = ordered.filter((c) => c.parentId === root.id)
      const collapsed = Boolean(collapsedParents[root.id])
      rows.push({
        stage: root,
        depth: 0,
        hasChildren: children.length > 0,
        collapsed,
      })
      if (!collapsed) {
        for (const child of children) {
          rows.push({
            stage: child,
            depth: 1,
            hasChildren: false,
            collapsed: false,
          })
        }
      }
    }

    // Include orphan stages if any parentId didn't match a root
    const includedIds = new Set(rows.map((r) => r.stage.id))
    for (const extra of ordered) {
      if (!includedIds.has(extra.id)) {
        rows.push({
          stage: extra,
          depth: 0,
          hasChildren: false,
          collapsed: false,
        })
      }
    }

    return rows
  }, [collapsedParents, roadmap.stages])

  // Determine timeline date bounds
  const { rangeStart, totalDays, canvasWidth } = useMemo(() => {
    const allDates: string[] = [todayDate]
    for (const st of roadmap.stages) {
      if (st.startDate) allDates.push(st.startDate)
      if (st.endDate) allDates.push(st.endDate)
    }
    for (const ms of roadmap.milestones) {
      allDates.push(ms.targetDate)
    }
    allDates.sort()

    const padBefore =
      scale === 'day' ? 10 : scale === 'week' ? 21 : scale === 'month' ? 40 : 90
    const padAfter =
      scale === 'day' ? 24 : scale === 'week' ? 48 : scale === 'month' ? 95 : 210

    const minDate = addDays(allDates[0] ?? todayDate, -padBefore)
    const maxDate = addDays(
      allDates[allDates.length - 1] ?? todayDate,
      padAfter,
    )
    const span = Math.max(45, daysBetween(minDate, maxDate))
    return {
      rangeStart: minDate,
      rangeEnd: maxDate,
      totalDays: span,
      canvasWidth: Math.max(720, Math.round(span * pxPerDay)),
    }
  }, [pxPerDay, roadmap.milestones, roadmap.stages, scale, todayDate])

  const xForDate = (isoDate: string): number =>
    Math.round(daysBetween(rangeStart, isoDate) * pxPerDay)

  const todayLeftPx = xForDate(todayDate)

  // Generate scale axis ticks
  const axisTicks = useMemo<AxisTick[]>(() => {
    const ticks: AxisTick[] = []
    if (scale === 'day') {
      for (let d = 0; d <= totalDays; d += 1) {
        const cur = addDays(rangeStart, d)
        ticks.push({
          key: cur,
          leftPx: Math.round(d * pxPerDay),
          label: cur.slice(8, 10),
          subLabel:
            cur.slice(8, 10) === '01' || d === 0
              ? `${SHORT_MONTHS[Number(cur.slice(5, 7)) - 1]} ${cur.slice(2, 4)}`
              : undefined,
        })
      }
      return ticks
    }

    if (scale === 'week') {
      for (let d = 0; d <= totalDays; d += 7) {
        const cur = addDays(rangeStart, d)
        ticks.push({
          key: cur,
          leftPx: Math.round(d * pxPerDay),
          label: formatShortDay(cur),
          subLabel: d === 0 || cur.slice(8, 10) <= '07' ? cur.slice(0, 4) : undefined,
        })
      }
      return ticks
    }

    // Month & Year ticks aligned to 1st of month
    let cursor = `${rangeStart.slice(0, 7)}-01`
    if (cursor < rangeStart) cursor = addMonths(cursor, 1)
    const stepMonths = scale === 'year' ? 2 : 1

    while (daysBetween(rangeStart, cursor) <= totalDays) {
      const mIdx = Number(cursor.slice(5, 7)) - 1
      ticks.push({
        key: cursor,
        leftPx: xForDate(cursor),
        label: SHORT_MONTHS[mIdx] ?? cursor.slice(5, 7),
        subLabel:
          mIdx === 0 || ticks.length === 0 ? cursor.slice(0, 4) : undefined,
      })
      cursor = addMonths(cursor, stepMonths)
    }

    return ticks
  }, [pxPerDay, rangeStart, scale, totalDays])

  const effectiveDatesOf = (stage: RoadmapStage) => {
    if (drag && drag.stageId === stage.id) {
      return {
        startDate: drag.previewStart,
        endDate: drag.previewEnd,
      }
    }
    return {
      startDate: stage.startDate,
      endDate: stage.endDate,
    }
  }

  // Compute SVG dependency edges between visible scheduled bars
  const dependencyEdges = useMemo<DependencyEdgeGeometry[]>(() => {
    const rowIndexById = new Map<string, number>()
    visibleRows.forEach((r, idx) => rowIndexById.set(r.stage.id, idx))

    const edges: DependencyEdgeGeometry[] = []

    for (const row of visibleRows) {
      const target = row.stage
      const targetIdx = rowIndexById.get(target.id)
      const targetDates = effectiveDatesOf(target)
      if (
        targetIdx === undefined ||
        !targetDates.startDate ||
        !targetDates.endDate
      ) {
        continue
      }
      const toX = Math.round(
        daysBetween(rangeStart, targetDates.startDate) * pxPerDay,
      )
      const toY = targetIdx * ROW_HEIGHT + ROW_HEIGHT / 2

      for (const depId of target.dependencyIds) {
        const sourceIdx = rowIndexById.get(depId)
        const sourceStage = roadmap.stages.find((s) => s.id === depId)
        if (sourceIdx === undefined || !sourceStage) continue
        const sourceDates =
          drag && drag.stageId === sourceStage.id
            ? { startDate: drag.previewStart, endDate: drag.previewEnd }
            : {
                startDate: sourceStage.startDate,
                endDate: sourceStage.endDate,
              }
        if (!sourceDates.startDate || !sourceDates.endDate) continue

        const startPx = Math.round(
          daysBetween(rangeStart, sourceDates.startDate) * pxPerDay,
        )
        const widthPx = Math.max(
          18,
          Math.round(
            (daysBetween(sourceDates.startDate, sourceDates.endDate) + 1) *
              pxPerDay,
          ),
        )
        const fromX = startPx + widthPx
        const fromY = sourceIdx * ROW_HEIGHT + ROW_HEIGHT / 2

        edges.push({
          id: `${depId}->${target.id}`,
          fromStageId: depId,
          toStageId: target.id,
          fromX,
          fromY,
          toX,
          toY,
          active:
            selectedStageId === target.id || selectedStageId === sourceStage.id,
          overdue:
            isStageOverdue(target, roadmap.statuses, todayDate) ||
            isStageOverdue(sourceStage, roadmap.statuses, todayDate),
          label: `${sourceStage.title} → ${target.title}`,
        })
      }
    }

    return edges
  }, [
    drag,
    pxPerDay,
    rangeStart,
    roadmap.stages,
    roadmap.statuses,
    selectedStageId,
    todayDate,
    visibleRows,
  ])

  const beginBarDrag = (
    event: PointerEvent<HTMLElement>,
    stage: RoadmapStage,
    mode: DragPreviewState['mode'],
  ) => {
    if (!stage.startDate || !stage.endDate) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({
      stageId: stage.id,
      mode,
      originClientX: event.clientX,
      initialStart: stage.startDate,
      initialEnd: stage.endDate,
      previewStart: stage.startDate,
      previewEnd: stage.endDate,
    })
  }

  const updateBarDrag = (event: PointerEvent<HTMLElement>) => {
    if (!drag) return
    const deltaDays = Math.round(
      (event.clientX - drag.originClientX) / pxPerDay,
    )
    if (drag.mode === 'move') {
      setDrag({
        ...drag,
        previewStart: addDays(drag.initialStart, deltaDays),
        previewEnd: addDays(drag.initialEnd, deltaDays),
      })
    } else if (drag.mode === 'resize-start') {
      const candidate = addDays(drag.initialStart, deltaDays)
      setDrag({
        ...drag,
        previewStart:
          candidate <= drag.initialEnd ? candidate : drag.initialEnd,
      })
    } else {
      const candidate = addDays(drag.initialEnd, deltaDays)
      setDrag({
        ...drag,
        previewEnd:
          candidate >= drag.initialStart ? candidate : drag.initialStart,
      })
    }
  }

  const commitBarDrag = (event: PointerEvent<HTMLElement>) => {
    if (!drag) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (
      drag.previewStart !== drag.initialStart ||
      drag.previewEnd !== drag.initialEnd
    ) {
      onUpdateStage(drag.stageId, {
        startDate: drag.previewStart,
        endDate: drag.previewEnd,
      })
    }
    setDrag(null)
  }

  const handleBarKeyDown = (
    event: KeyboardEvent<HTMLDivElement>,
    stage: RoadmapStage,
  ) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelectStage(stage.id)
      return
    }
    if (!stage.startDate || !stage.endDate) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const step = event.key === 'ArrowRight' ? 1 : -1
      if (event.shiftKey) {
        const nextEnd = addDays(stage.endDate, step)
        if (nextEnd >= stage.startDate) {
          onUpdateStage(stage.id, { endDate: nextEnd })
        }
      } else {
        onUpdateStage(stage.id, {
          startDate: addDays(stage.startDate, step),
          endDate: addDays(stage.endDate, step),
        })
      }
    }
  }

  const scrollToToday = () => {
    const el = scrollerRef.current
    if (!el) return
    const targetScroll = Math.max(0, todayLeftPx - el.clientWidth * 0.35)
    el.scrollTo({ left: targetScroll, behavior: 'smooth' })
  }

  return (
    <section className="rn-rm-timeline-wrap" aria-label="Roadmap timeline">
      {/* Timeline Controls Bar */}
      <div className="rn-rm-subbar">
        <div className="rn-segmented" role="tablist" aria-label="Timeline scale">
          {(['day', 'week', 'month', 'year'] as const).map((sc) => (
            <button
              key={sc}
              type="button"
              role="tab"
              aria-selected={scale === sc}
              className={`rn-segmented__btn ${
                scale === sc ? 'is-active' : ''
              }`.trim()}
              onClick={() => onScaleChange(sc)}
            >
              {sc.charAt(0).toUpperCase() + sc.slice(1)}
            </button>
          ))}
        </div>

        <Button size="sm" variant="outline" onClick={scrollToToday}>
          Jump to Today
        </Button>

        <Button
          size="sm"
          variant="ghost"
          leadingIcon={<Icon name="goals" size={13} />}
          onClick={onRequestNewMilestone}
        >
          + Milestone
        </Button>

        <span className="rn-rm-subbar__hint">
          Drag bars or handles to reschedule · ←/→ keys nudge dates (⇧ resizes)
        </span>
      </div>

      {/* Unified Sticky-Column Horizontal/Vertical Scroll Grid */}
      <div className="rn-rm-timeline-scroller" ref={scrollerRef}>
        <div
          className="rn-rm-timeline-table"
          style={{ width: `${248 + canvasWidth}px` }}
        >
          {/* Sticky Header Row */}
          <div className="rn-rm-tl-header">
            <div className="rn-rm-tl-corner">
              <span className="rn-eyebrow">// STAGES ({visibleRows.length})</span>
            </div>

            <div
              className="rn-rm-tl-axis"
              style={{ width: `${canvasWidth}px` }}
            >
              {axisTicks.map((tick) => (
                <div
                  key={tick.key}
                  className="rn-rm-tl-tick"
                  style={{ left: `${tick.leftPx}px` }}
                >
                  {tick.subLabel && (
                    <span className="rn-rm-tl-tick__sub">{tick.subLabel}</span>
                  )}
                  <span className="rn-rm-tl-tick__main">{tick.label}</span>
                </div>
              ))}

              {/* Today Badge on Axis */}
              <div
                className="rn-rm-tl-today-flag"
                style={{ left: `${todayLeftPx}px` }}
              >
                TODAY
              </div>

              {/* Milestones Rail */}
              {roadmap.milestones.map((ms) => (
                <Milestone
                  key={ms.id}
                  milestone={ms}
                  todayDate={todayDate}
                  variant="timeline"
                  leftPx={xForDate(ms.targetDate)}
                  onToggleComplete={onToggleMilestone}
                />
              ))}
            </div>
          </div>

          {/* Body Rows + Shared Canvas Overlay */}
          <div className="rn-rm-tl-body">
            {/* Sticky Left Stage Column */}
            <div className="rn-rm-tl-labels">
              {visibleRows.map(({ stage, depth, hasChildren, collapsed }) => {
                const done = isStageCompleted(stage, roadmap.statuses)
                const statusObj = roadmap.statuses.find(
                  (s) => s.id === stage.statusId,
                )
                const isActive = statusObj?.kind === 'active'
                const isSelected = stage.id === selectedStageId

                return (
                  <div
                    key={stage.id}
                    className={`rn-rm-tl-label-row ${
                      isSelected ? 'is-selected' : ''
                    }`.trim()}
                    data-depth={depth}
                    style={{ height: `${ROW_HEIGHT}px` }}
                  >
                    {hasChildren ? (
                      <button
                        type="button"
                        className="rn-rm-tl-collapse"
                        aria-label={
                          collapsed
                            ? `Expand ${stage.title}`
                            : `Collapse ${stage.title}`
                        }
                        aria-expanded={!collapsed}
                        onClick={() =>
                          setCollapsedParents((prev) => ({
                            ...prev,
                            [stage.id]: !prev[stage.id],
                          }))
                        }
                      >
                        <Icon
                          name={collapsed ? 'chevron-right' : 'chevron-down'}
                          size={11}
                        />
                      </button>
                    ) : (
                      <span className="rn-rm-tl-collapse-spacer" />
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
                      className="rn-rm-tl-stage-btn"
                      onClick={() => onSelectStage(stage.id)}
                      title={stage.title}
                    >
                      {stage.title}
                    </button>
                  </div>
                )
              })}
            </div>

            {/* Right Timeline Canvas */}
            <div
              className="rn-rm-tl-canvas"
              style={{
                width: `${canvasWidth}px`,
                height: `${visibleRows.length * ROW_HEIGHT}px`,
              }}
            >
              {/* Vertical Tick Hairlines */}
              {axisTicks.map((tick) => (
                <span
                  key={`grid-${tick.key}`}
                  className="rn-rm-tl-gridline"
                  style={{ left: `${tick.leftPx}px` }}
                  aria-hidden="true"
                />
              ))}

              {/* Vertical Cobalt Today Line */}
              <div
                className="rn-rm-tl-today-line"
                style={{ left: `${todayLeftPx}px` }}
                aria-hidden="true"
              />

              {/* Directed Dependency Curves */}
              <DependencyLines
                width={canvasWidth}
                height={visibleRows.length * ROW_HEIGHT}
                edges={dependencyEdges}
              />

              {/* Horizontal Row Tracks & Draggable Stage Bars */}
              {visibleRows.map(({ stage, depth }, rowIdx) => {
                const { startDate, endDate } = effectiveDatesOf(stage)
                const progress = computeStageProgress(
                  stage,
                  roadmap.stages,
                  tasks,
                  roadmap.statuses,
                )
                const done = isStageCompleted(stage, roadmap.statuses)
                const overdue = isStageOverdue(
                  stage,
                  roadmap.statuses,
                  todayDate,
                )
                const statusObj = roadmap.statuses.find(
                  (s) => s.id === stage.statusId,
                )
                const isActive = statusObj?.kind === 'active'
                const isSelected = stage.id === selectedStageId
                const isDraggingThis = drag?.stageId === stage.id

                if (!startDate || !endDate) {
                  return (
                    <div
                      key={stage.id}
                      className="rn-rm-tl-track"
                      style={{
                        top: `${rowIdx * ROW_HEIGHT}px`,
                        height: `${ROW_HEIGHT}px`,
                      }}
                    >
                      <button
                        type="button"
                        className="rn-rm-unscheduled-btn"
                        style={{ left: `${Math.max(12, todayLeftPx)}px` }}
                        onClick={() =>
                          onUpdateStage(stage.id, {
                            startDate: todayDate,
                            endDate: addDays(todayDate, 14),
                          })
                        }
                      >
                        + Place on timeline
                      </button>
                    </div>
                  )
                }

                const leftPx = xForDate(startDate)
                const spanDays = Math.max(1, daysBetween(startDate, endDate) + 1)
                const widthPx = Math.max(24, Math.round(spanDays * pxPerDay))

                return (
                  <div
                    key={stage.id}
                    className={`rn-rm-tl-track ${
                      isSelected ? 'is-selected' : ''
                    }`.trim()}
                    style={{
                      top: `${rowIdx * ROW_HEIGHT}px`,
                      height: `${ROW_HEIGHT}px`,
                    }}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={`${stage.title}: ${startDate} to ${endDate}, ${progress}% complete`}
                      className={[
                        'rn-rm-bar',
                        depth === 1 ? 'rn-rm-bar--sub' : '',
                        done ? 'is-done' : '',
                        isActive ? 'is-active' : '',
                        overdue ? 'is-overdue' : '',
                        isSelected ? 'is-selected' : '',
                        isDraggingThis ? 'is-dragging' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      style={{
                        left: `${leftPx}px`,
                        width: `${widthPx}px`,
                      }}
                      onClick={() => onSelectStage(stage.id)}
                      onKeyDown={(e) => handleBarKeyDown(e, stage)}
                    >
                      {/* Resize Start Handle */}
                      <span
                        className="rn-rm-bar__handle rn-rm-bar__handle--start"
                        title="Drag to adjust start date"
                        onPointerDown={(e) =>
                          beginBarDrag(e, stage, 'resize-start')
                        }
                        onPointerMove={updateBarDrag}
                        onPointerUp={commitBarDrag}
                        onPointerCancel={commitBarDrag}
                      />

                      {/* Draggable Bar Body */}
                      <div
                        className="rn-rm-bar__body"
                        onPointerDown={(e) => beginBarDrag(e, stage, 'move')}
                        onPointerMove={updateBarDrag}
                        onPointerUp={commitBarDrag}
                        onPointerCancel={commitBarDrag}
                      >
                        <span
                          className="rn-rm-bar__fill"
                          style={{ width: `${progress}%` }}
                          aria-hidden="true"
                        />
                        <span className="rn-rm-bar__title">{stage.title}</span>
                        {widthPx >= 86 && (
                          <span className="rn-rm-bar__pct">{progress}%</span>
                        )}
                      </div>

                      {/* Resize End Handle */}
                      <span
                        className="rn-rm-bar__handle rn-rm-bar__handle--end"
                        title="Drag to adjust deadline"
                        onPointerDown={(e) =>
                          beginBarDrag(e, stage, 'resize-end')
                        }
                        onPointerMove={updateBarDrag}
                        onPointerUp={commitBarDrag}
                        onPointerCancel={commitBarDrag}
                      />

                      {/* Live Date Tooltip while dragging */}
                      {isDraggingThis && (
                        <span className="rn-rm-bar__preview" role="status">
                          {startDate} → {endDate} ({spanDays}d)
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="rn-rm-timeline-foot">
        <Button
          size="sm"
          variant="ghost"
          leadingIcon={<Icon name="plus" size={13} />}
          onClick={() => onAddStage(null)}
        >
          Add stage
        </Button>
      </div>
    </section>
  )
}
