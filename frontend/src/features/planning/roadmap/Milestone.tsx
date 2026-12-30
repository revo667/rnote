import { dayLabel, daysBetween } from '../../../domain/dates'
import type { RoadmapMilestone } from './types'

export interface MilestoneProps {
  milestone: RoadmapMilestone
  todayDate: string
  variant?: 'timeline' | 'inline' | 'card'
  leftPx?: number
  linkedStageTitle?: string
  selected?: boolean
  onToggleComplete?: (milestoneId: string) => void
  onSelect?: (milestoneId: string) => void
  onOpenCalendarDate?: (date: string) => void
  onDelete?: (milestoneId: string) => void
}

function DiamondGlyph({
  filled,
  overdue,
  size = 14,
}: {
  filled: boolean
  overdue?: boolean
  size?: number
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      className={`rn-rm-diamond ${filled ? 'is-filled' : ''} ${
        overdue ? 'is-overdue' : ''
      }`.trim()}
      aria-hidden="true"
    >
      <polygon
        points="8,1.4 14.6,8 8,14.6 1.4,8"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  )
}

export function Milestone({
  milestone,
  todayDate,
  variant = 'inline',
  leftPx = 0,
  linkedStageTitle,
  selected = false,
  onToggleComplete,
  onSelect,
  onOpenCalendarDate,
  onDelete,
}: MilestoneProps) {
  const isCompleted = Boolean(milestone.completedAt)
  const deltaDays = daysBetween(todayDate, milestone.targetDate)
  const isOverdue = !isCompleted && deltaDays < 0

  const distanceText = isCompleted
    ? 'Completed'
    : deltaDays === 0
      ? 'Due today'
      : deltaDays > 0
        ? `In ${deltaDays}d`
        : `${Math.abs(deltaDays)}d overdue`

  if (variant === 'timeline') {
    return (
      <div
        className={`rn-rm-ms-pin ${isCompleted ? 'is-done' : ''} ${
          isOverdue ? 'is-overdue' : ''
        } ${selected ? 'is-selected' : ''}`.trim()}
        style={{ left: `${leftPx}px` }}
      >
        <span className="rn-rm-ms-pin__stem" aria-hidden="true" />
        <button
          type="button"
          className="rn-rm-ms-pin__chip"
          title={`${milestone.title} · ${milestone.targetDate} (${distanceText})`}
          onClick={() =>
            onSelect ? onSelect(milestone.id) : onToggleComplete?.(milestone.id)
          }
        >
          <DiamondGlyph filled={isCompleted} overdue={isOverdue} size={13} />
          <span className="rn-rm-ms-pin__label">{milestone.title}</span>
          <span className="rn-rm-ms-pin__date">
            {dayLabel(milestone.targetDate, todayDate)}
          </span>
        </button>
      </div>
    )
  }

  if (variant === 'card') {
    return (
      <article
        className={`rn-rm-ms-card ${isCompleted ? 'is-done' : ''} ${
          isOverdue ? 'is-overdue' : ''
        }`.trim()}
      >
        <button
          type="button"
          className="rn-rm-ms-card__toggle"
          aria-label={
            isCompleted
              ? `Mark milestone "${milestone.title}" incomplete`
              : `Mark milestone "${milestone.title}" completed`
          }
          aria-pressed={isCompleted}
          onClick={() => onToggleComplete?.(milestone.id)}
        >
          <DiamondGlyph filled={isCompleted} overdue={isOverdue} size={16} />
        </button>

        <div className="rn-rm-ms-card__body">
          <div className="rn-rm-ms-card__top">
            <strong className="rn-rm-ms-card__title">{milestone.title}</strong>
            <span
              className={`rn-badge ${
                isOverdue
                  ? 'rn-badge--alert'
                  : isCompleted
                    ? 'rn-badge--ok'
                    : ''
              }`.trim()}
            >
              {distanceText}
            </span>
          </div>
          {milestone.description && (
            <p className="rn-rm-ms-card__desc">{milestone.description}</p>
          )}
          <div className="rn-rm-ms-card__meta">
            <button
              type="button"
              className="rn-task-date-btn"
              onClick={() => onOpenCalendarDate?.(milestone.targetDate)}
              title="View target date in Calendar"
            >
              <span>{milestone.targetDate}</span>
            </button>
            {linkedStageTitle && (
              <span className="rn-mono-note">Stage: {linkedStageTitle}</span>
            )}
          </div>
        </div>
      </article>
    )
  }

  return (
    <div
      className={`rn-rm-ms-inline ${isCompleted ? 'is-done' : ''} ${
        isOverdue ? 'is-overdue' : ''
      }`.trim()}
    >
      <button
        type="button"
        className="rn-rm-ms-inline__check"
        aria-label={
          isCompleted
            ? `Reopen milestone "${milestone.title}"`
            : `Complete milestone "${milestone.title}"`
        }
        aria-pressed={isCompleted}
        onClick={() => onToggleComplete?.(milestone.id)}
      >
        <DiamondGlyph filled={isCompleted} overdue={isOverdue} size={14} />
      </button>

      <span className="rn-rm-ms-inline__tag">Milestone</span>
      <strong className="rn-rm-ms-inline__title">{milestone.title}</strong>

      {linkedStageTitle && (
        <span className="rn-rm-ms-inline__stage">{linkedStageTitle}</span>
      )}

      <button
        type="button"
        className="rn-task-date-btn"
        onClick={() => onOpenCalendarDate?.(milestone.targetDate)}
      >
        <span>{milestone.targetDate}</span>
      </button>

      <span
        className={`rn-badge ${
          isOverdue ? 'rn-badge--alert' : isCompleted ? 'rn-badge--ok' : ''
        }`.trim()}
      >
        {distanceText}
      </span>

      {onDelete && (
        <button
          type="button"
          className="rn-tree__quick-btn"
          aria-label={`Remove milestone "${milestone.title}"`}
          onClick={() => onDelete(milestone.id)}
        >
          ✕
        </button>
      )}
    </div>
  )
}
