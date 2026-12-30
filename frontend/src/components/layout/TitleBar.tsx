import type { ReactNode } from 'react'
import type { AgentId, AgentRunStatus, LayoutState, ViewId } from '../../design/types'
import { IconButton } from '../primitives/IconButton'
import { Tooltip } from '../primitives/Tooltip'
import { useVisuals } from './AppShell'

const VIEW_LABELS: Record<ViewId, string> = {
  today: 'Today',
  notes: 'Notes',
  tasks: 'Tasks',
  calendar: 'Calendar',
  ai: 'AI Workspace',
  planning: 'Planning',
  search: 'Search',
  notifications: 'Notifications',
  settings: 'Settings',
}

export interface TitleBarProps {
  layout: LayoutState
  onLayoutChange: (patch: Partial<LayoutState>) => void
  onOpenCommandPalette: () => void
  activeSpaceName?: string
  activeDocumentTitle?: string
  syncStatusLabel?: string
  activeAgentId?: AgentId
  activeAgentStatus?: AgentRunStatus
  pendingApprovalsCount?: number
  wordmark?: ReactNode
  trailingExtra?: ReactNode
}

export function TitleBar({
  layout,
  onLayoutChange,
  onOpenCommandPalette,
  activeSpaceName = 'Personal',
  activeDocumentTitle,
  syncStatusLabel = 'Local SQLite · Saved',
  activeAgentId = 'claude',
  activeAgentStatus = 'idle',
  pendingApprovalsCount = 0,
  wordmark,
  trailingExtra,
}: TitleBarProps) {
  const { Icon, Wordmark, AgentIndicator } = useVisuals()

  return (
    <div className="rn-titlebar" data-tauri-drag-region>
      <div className="rn-titlebar__left">
        <div className="rn-titlebar__traffic-spacer" aria-hidden="true" />

        {!layout.focusMode && (
          <Tooltip content={layout.explorerOpen ? 'Hide Explorer' : 'Show Explorer'} shortcut={['⌘', '\\']} side="bottom">
            <IconButton
              size="sm"
              label={layout.explorerOpen ? 'Hide Explorer' : 'Show Explorer'}
              active={layout.explorerOpen}
              onClick={() => onLayoutChange({ explorerOpen: !layout.explorerOpen })}
            >
              <Icon name="sidebar" size={15} />
            </IconButton>
          </Tooltip>
        )}

        <div className="rn-titlebar__breadcrumb" aria-label="Current location">
          <span className="rn-titlebar__crumb-muted">{activeSpaceName}</span>
          <span className="rn-titlebar__crumb-sep" aria-hidden="true">/</span>
          <span className="rn-titlebar__crumb-current">
            {activeDocumentTitle ?? VIEW_LABELS[layout.view]}
          </span>
          <span className="rn-titlebar__status" title={syncStatusLabel}>
            {syncStatusLabel}
          </span>
        </div>
      </div>

      <div className="rn-titlebar__center" data-tauri-drag-region>
        {wordmark ?? <Wordmark compact />}
      </div>

      <div className="rn-titlebar__right">
        {trailingExtra}

        <button
          type="button"
          className="rn-titlebar__search-pill"
          onClick={onOpenCommandPalette}
          aria-label="Open Command Palette (Command K)"
        >
          <Icon name="search" size={13} />
          <span>Search or jump…</span>
          <span className="rn-kbd-group" aria-hidden="true">
            <kbd className="rn-kbd">⌘</kbd>
            <kbd className="rn-kbd">K</kbd>
          </span>
        </button>

        <Tooltip
          content={layout.focusMode ? 'Exit Focus Mode' : 'Focus Mode'}
          shortcut={['⌘', '⇧', '↵']}
          side="bottom"
        >
          <IconButton
            size="sm"
            label={layout.focusMode ? 'Exit Focus Mode' : 'Enter Focus Mode'}
            active={layout.focusMode}
            onClick={() => onLayoutChange({ focusMode: !layout.focusMode })}
          >
            <Icon name="focus" size={15} />
          </IconButton>
        </Tooltip>

        <Tooltip
          content={layout.assistantOpen ? 'Hide AI Assistant' : 'Open AI Assistant'}
          shortcut={['⌘', 'J']}
          side="bottom"
        >
          <button
            type="button"
            className={`rn-titlebar__ai-toggle ${layout.assistantOpen ? 'is-active' : ''}`.trim()}
            aria-pressed={layout.assistantOpen}
            aria-label="Toggle AI Assistant panel"
            onClick={() => onLayoutChange({ assistantOpen: !layout.assistantOpen })}
          >
            <AgentIndicator agent={activeAgentId} status={activeAgentStatus} size={14} />
            <span>AI</span>
            {pendingApprovalsCount > 0 && (
              <span className="rn-titlebar__approval-count" aria-label={`${pendingApprovalsCount} pending approvals`}>
                {pendingApprovalsCount}
              </span>
            )}
          </button>
        </Tooltip>
      </div>
    </div>
  )
}
