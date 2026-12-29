import { useMemo, useState } from 'react'
import type {
  NotificationItem,
  NotificationKind,
  ViewId,
  ViewState,
} from '../../design/types'
import { useVisuals } from '../../components/layout/AppShell'
import { Button } from '../../components/primitives/Button'
import { EmptyState } from '../../components/primitives/EmptyState'
import { Menu, MenuItem, MenuLabel } from '../../components/primitives/Menu'

type NotificationFilter = 'all' | 'unread' | 'reminders' | 'approvals'

const KIND_LABELS: Record<NotificationKind, string> = {
  agent_approval: 'AI APPROVAL',
  overdue: 'OVERDUE TASK',
  calendar: 'CALENDAR',
  reminder: 'REMINDER',
}

const DEFAULT_ACTION_LABEL: Record<NotificationKind, string> = {
  agent_approval: 'Review proposals',
  overdue: 'Open task',
  calendar: 'Open schedule',
  reminder: 'View details',
}

export interface NotificationsViewProps {
  state?: ViewState
  notifications?: NotificationItem[]
  macosEnabled?: boolean
  onToggleRead?: (notificationId: string) => void
  onMarkAllRead?: () => void
  onSnooze?: (notificationId: string, durationLabel: string) => void
  onOpenTarget?: (targetView: ViewId, targetId?: string) => void
  onConfigurePermissions?: () => void
  onRetry?: () => void
}

export function NotificationsView({
  state = 'ready',
  notifications = [],
  macosEnabled = true,
  onToggleRead,
  onMarkAllRead,
  onSnooze,
  onOpenTarget,
  onConfigurePermissions,
  onRetry,
}: NotificationsViewProps) {
  const { Artwork, Icon } = useVisuals()
  const [filter, setFilter] = useState<NotificationFilter>('all')
  const [snoozedNote, setSnoozedNote] = useState<string | null>(null)

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  )

  const filtered = useMemo(() => {
    return notifications.filter((item) => {
      if (filter === 'unread') return !item.read
      if (filter === 'approvals') return item.kind === 'agent_approval'
      if (filter === 'reminders') {
        return (
          item.kind === 'calendar' ||
          item.kind === 'reminder' ||
          item.kind === 'overdue'
        )
      }
      return true
    })
  }, [filter, notifications])

  if (state !== 'ready') {
    return (
      <div className="rn-page">
        <EmptyState
          mode={state}
          indexTag={
            state === 'error'
              ? '// NOTIFICATION DISPATCH ERROR'
              : state === 'loading'
                ? '// CHECKING REMINDERS'
                : '// INBOX QUIET'
          }
          title={
            state === 'error'
              ? 'Could not load reminders and system alerts'
              : 'No active notifications'
          }
          description={
            state === 'error'
              ? 'Local reminder scheduler or macOS notification bridge returned an error.'
              : 'Upcoming calendar reminders, overdue tasks, and pending AI change approvals appear here.'
          }
          artwork={<Artwork variant="empty" />}
          primaryAction={
            state === 'error' ? (
              <Button variant="primary" onClick={onRetry}>
                Retry
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  return (
    <div className="rn-page rn-notifications-view">
      <header className="rn-view-header">
        <div>
          <span className="rn-eyebrow">
            // REMINDERS · SCHEDULE ALERTS · AI APPROVAL QUEUE
          </span>
          <h1 className="rn-display-title">Notifications</h1>
        </div>

        <div className="rn-view-header__controls">
          <button
            type="button"
            className="rn-status-pill"
            onClick={onConfigurePermissions}
            title="Configure macOS system notification preferences"
          >
            <span
              className={`rn-status-pill__dot ${macosEnabled ? 'is-on' : ''}`.trim()}
              aria-hidden="true"
            />
            <span>
              macOS Alerts: {macosEnabled ? 'Enabled' : 'Muted'}
            </span>
          </button>

          {unreadCount > 0 && (
            <Button size="sm" variant="outline" onClick={onMarkAllRead}>
              Mark all as read ({unreadCount})
            </Button>
          )}
        </div>
      </header>

      {/* Filter Tabs */}
      <div className="rn-notifications-bar">
        <div className="rn-segmented" role="tablist" aria-label="Notification filters">
          {(
            [
              { id: 'all', label: `All (${notifications.length})` },
              { id: 'unread', label: `Unread (${unreadCount})` },
              { id: 'reminders', label: 'Reminders & Tasks' },
              { id: 'approvals', label: 'AI Approvals' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              className={`rn-segmented__btn ${filter === tab.id ? 'is-active' : ''}`.trim()}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {snoozedNote && <span className="rn-mono-note">{snoozedNote}</span>}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          compact
          mode="empty"
          indexTag="// ALL CAUGHT UP"
          title="No notifications in this view"
          description="You have reviewed all reminders and pending agent proposals."
          artwork={<Artwork variant="empty" />}
        />
      ) : (
        <section className="rn-ledger rn-ledger--spacious" aria-label="Notification list">
          {filtered.map((item) => (
            <article
              key={item.id}
              className={`rn-notif-row ${!item.read ? 'is-unread' : ''}`.trim()}
            >
              <button
                type="button"
                className={`rn-notif-row__dot ${!item.read ? 'is-unread' : ''}`.trim()}
                aria-label={item.read ? 'Mark as unread' : 'Mark as read'}
                title={item.read ? 'Mark as unread' : 'Mark as read'}
                onClick={() => onToggleRead?.(item.id)}
              />

              <div className="rn-notif-row__body">
                <div className="rn-notif-row__meta">
                  <span className={`rn-kind-pill rn-kind-pill--${item.kind}`}>
                    {KIND_LABELS[item.kind]}
                  </span>
                  <span className="rn-mono-note">{item.timeLabel}</span>
                </div>
                <strong className="rn-notif-row__title">{item.title}</strong>
                <p className="rn-notif-row__detail">{item.detail}</p>
              </div>

              <div className="rn-notif-row__actions">
                <Button
                  size="sm"
                  variant={!item.read ? 'primary' : 'outline'}
                  onClick={() => onOpenTarget?.(item.targetView, item.targetId)}
                >
                  {DEFAULT_ACTION_LABEL[item.kind]}
                </Button>

                <Menu
                  label={`Snooze or manage "${item.title}"`}
                  align="end"
                  width={190}
                  triggerClassName="rn-icon-btn rn-icon-btn--sm rn-icon-btn--ghost"
                  trigger={<Icon name="clock" size={14} />}
                >
                  {(close) => (
                    <>
                      <MenuLabel>Snooze Reminder</MenuLabel>
                      {['15 minutes', '1 hour', 'Tomorrow 09:00'].map((dur) => (
                        <MenuItem
                          key={dur}
                          title={dur}
                          onSelect={() => {
                            onSnooze?.(item.id, dur)
                            setSnoozedNote(`Snoozed for ${dur}`)
                            window.setTimeout(() => setSnoozedNote(null), 2200)
                            close()
                          }}
                        />
                      ))}
                    </>
                  )}
                </Menu>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  )
}
