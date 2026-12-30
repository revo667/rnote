import type { ReactNode } from 'react'
import type { ViewId } from '../../design/types'
import { useVisuals } from '../layout/AppShell'
import { IconButton } from '../primitives/IconButton'
import { Tooltip } from '../primitives/Tooltip'

interface RailItem {
  id: ViewId
  label: string
  icon: string
  shortcut: string[]
}

const PRIMARY_ITEMS: RailItem[] = [
  { id: 'today', label: 'Today', icon: 'today', shortcut: ['⌘', '1'] },
  { id: 'notes', label: 'Notes & Editor', icon: 'notes', shortcut: ['⌘', '2'] },
  { id: 'tasks', label: 'Tasks', icon: 'tasks', shortcut: ['⌘', '3'] },
  { id: 'calendar', label: 'Calendar', icon: 'calendar', shortcut: ['⌘', '4'] },
  { id: 'ai', label: 'AI Workspace', icon: 'ai', shortcut: ['⌘', '5'] },
  { id: 'planning', label: 'Planning', icon: 'planning', shortcut: ['⌘', '6'] },
  { id: 'search', label: 'Search Vault', icon: 'search', shortcut: ['⌘', '⇧', 'F'] },
]

export interface NavigationRailProps {
  activeView: ViewId
  onSelectView: (view: ViewId) => void
  unreadNotifications?: number
  pendingTasksCount?: number
  brandMark?: ReactNode
}

export function NavigationRail({
  activeView,
  onSelectView,
  unreadNotifications = 0,
  pendingTasksCount = 0,
  brandMark,
}: NavigationRailProps) {
  const { BrandMark, Icon } = useVisuals()

  return (
    <div className="rn-rail">
      <div className="rn-rail__brand">
        <Tooltip content="rnote — Today" shortcut={['⌘', '1']} side="right">
          <button
            type="button"
            className="rn-rail__brand-btn"
            aria-label="rnote Home (Today)"
            onClick={() => onSelectView('today')}
          >
            {brandMark ?? <BrandMark size={22} />}
          </button>
        </Tooltip>
      </div>

      <div className="rn-rail__group" role="list">
        {PRIMARY_ITEMS.map((item) => {
          const isActive = activeView === item.id
          const showTaskDot = item.id === 'tasks' && pendingTasksCount > 0 && !isActive
          return (
            <div key={item.id} role="listitem" className="rn-rail__slot">
              <Tooltip content={item.label} shortcut={item.shortcut} side="right">
                <IconButton
                  size="lg"
                  variant={isActive ? 'cobalt' : 'ghost'}
                  label={item.label}
                  active={isActive}
                  badge={showTaskDot ? true : undefined}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onSelectView(item.id)}
                >
                  <Icon name={item.icon} size={18} />
                </IconButton>
              </Tooltip>
            </div>
          )
        })}
      </div>

      <div className="rn-rail__spacer" />

      <div className="rn-rail__group rn-rail__group--bottom" role="list">
        <div role="listitem" className="rn-rail__slot">
          <Tooltip content="Notifications" side="right">
            <IconButton
              size="lg"
              variant={activeView === 'notifications' ? 'cobalt' : 'ghost'}
              label={
                unreadNotifications > 0
                  ? `Notifications (${unreadNotifications} unread)`
                  : 'Notifications'
              }
              active={activeView === 'notifications'}
              badge={unreadNotifications > 0 ? unreadNotifications : undefined}
              aria-current={activeView === 'notifications' ? 'page' : undefined}
              onClick={() => onSelectView('notifications')}
            >
              <Icon name="notifications" size={18} />
            </IconButton>
          </Tooltip>
        </div>

        <div role="listitem" className="rn-rail__slot">
          <Tooltip content="Settings" shortcut={['⌘', ',']} side="right">
            <IconButton
              size="lg"
              variant={activeView === 'settings' ? 'cobalt' : 'ghost'}
              label="Settings"
              active={activeView === 'settings'}
              aria-current={activeView === 'settings' ? 'page' : undefined}
              onClick={() => onSelectView('settings')}
            >
              <Icon name="settings" size={18} />
            </IconButton>
          </Tooltip>
        </div>
      </div>
    </div>
  )
}
