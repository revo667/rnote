import type { ReactNode } from 'react'

export type ViewId =
  | 'today'
  | 'notes'
  | 'tasks'
  | 'calendar'
  | 'ai'
  | 'planning'
  | 'search'
  | 'notifications'
  | 'settings'

export type AgentId =
  | 'claude'
  | 'codex'
  | 'agy'
  | 'copilot'

export type ViewState =
  | 'ready'
  | 'empty'
  | 'loading'
  | 'error'

export interface LayoutState {
  view: ViewId
  explorerOpen: boolean
  assistantOpen: boolean
  focusMode: boolean
  explorerWidth: number
  assistantWidth: number
}

export interface ArtworkProps {
  variant: 'today' | 'empty' | 'assistant' | 'workspace'
  className?: string
}

export interface IconProps {
  name: string
  size?: number
  className?: string
}

export interface AppShellProps {
  titleBar: ReactNode
  rail: ReactNode
  explorer: ReactNode
  children: ReactNode
  assistant: ReactNode
  layout: LayoutState
  onLayoutChange: (patch: Partial<LayoutState>) => void
  visuals?: Partial<VisualComponents>
  commandPalette?: ReactNode
}

/* -------------------------------------------------------------------------- */
/* Shared Visual Component Contracts */
/* -------------------------------------------------------------------------- */

export interface BrandMarkProps {
  size?: number
  className?: string
}

export interface WordmarkProps {
  subtitle?: string
  compact?: boolean
  className?: string
}

export type WorkspacePattern = 'orbit' | 'grid' | 'horizon' | 'prism'

/** How a space or a folder looks in the list. Nothing chosen means the usual look. */
export interface Look {
  icon: string | null
  color: string | null
  /** A folder shown as a card, like a space */
  card: boolean
}

export interface WorkspaceIdentityProps {
  spaceId: string
  name: string
  subtitle?: string
  active?: boolean
  pattern?: WorkspacePattern
  look?: Partial<Look>
  /** The arrow keys of the tree stop here */
  inTree?: boolean
  collapsed?: boolean
  actions?: ReactNode
  onSelect?: () => void
  className?: string
}

export type AgentRunStatus =
  | 'idle'
  | 'thinking'
  | 'streaming'
  | 'awaiting_approval'
  | 'offline'

export interface AgentIndicatorProps {
  agent: AgentId
  status?: AgentRunStatus
  size?: number
  className?: string
}

export interface VisualComponents {
  BrandMark: (props: BrandMarkProps) => ReactNode
  Wordmark: (props: WordmarkProps) => ReactNode
  Icon: (props: IconProps) => ReactNode
  Artwork: (props: ArtworkProps) => ReactNode
  WorkspaceIdentity: (props: WorkspaceIdentityProps) => ReactNode
  AgentIndicator: (props: AgentIndicatorProps) => ReactNode
}

/* -------------------------------------------------------------------------- */
/* Domain & Interaction Models */
/* -------------------------------------------------------------------------- */

export interface Space {
  id: string
  name: string
  pattern: WorkspacePattern
  noteCount: number
  icon?: string | null
  color?: string | null
}

export interface FolderNode {
  id: string
  spaceId: string
  parentId: string | null
  name: string
  order: number
  icon?: string | null
  color?: string | null
  card?: boolean
}

export interface BacklinkItem {
  sourceNoteId: string
  sourceTitle: string
  spaceName: string
  excerpt: string
  linked: boolean
  updatedLabel: string
}

export interface NoteAttachment {
  id: string
  name: string
  kind: 'image' | 'pdf' | 'markdown' | 'file'
  sizeLabel: string
}

export interface NoteDocument {
  id: string
  spaceId: string
  /** The place in the list. Without one the title decides. */
  position?: number | null
  folderId: string | null
  title: string
  slug: string
  excerpt: string
  content: string
  tags: string[]
  pinned: boolean
  trashed: boolean
  isDaily?: boolean
  dailyDate?: string
  updatedAt: string
  updatedLabel: string
  readingMinutes: number
  wordCount: number
  linkedTaskIds: string[]
  attachments?: NoteAttachment[]
  backlinks: BacklinkItem[]
}

export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low' | 'none'

export type TaskBucket = 'inbox' | 'today' | 'upcoming' | 'completed'

export interface TaskItem {
  id: string
  title: string
  completed: boolean
  bucket: TaskBucket
  priority: TaskPriority
  dueDate: string | null
  dueLabel: string | null
  scheduledTime?: string
  durationMinutes?: number
  overdue?: boolean
  linkedNoteId?: string
  linkedNoteTitle?: string
  /** Written as a checkbox line in the linked note */
  inNote?: boolean
  spaceId: string
  tags: string[]
}

export type CalendarRangeMode = 'day' | 'week' | 'month'

export interface CalendarEventItem {
  id: string
  /** The stored event. Repeats and events over several days share it. */
  eventId: string
  /** Set when this is a date of a plan and not an event */
  planId?: string
  allDay?: boolean
  repeats?: boolean
  title: string
  date: string
  startTime: string
  endTime: string
  timezone: string
  location?: string
  category: 'meeting' | 'deep-work' | 'personal' | 'deadline'
  linkedNoteId?: string
  linkedNoteTitle?: string
  spaceId: string
  notes?: string
}

export type ThinkingLevel = 'low' | 'medium' | 'high'

export interface AgentModelOption {
  id: string
  name: string
  summary: string
  supportsThinking: boolean
}

export interface AgentRuntimeInfo {
  id: AgentId
  name: string
  command: string
  installed: boolean
  binaryPath: string | null
  version: string | null
  accountLabel: string
  status: AgentRunStatus
  models: AgentModelOption[]
  defaultModelId: string
}

export interface ContextMention {
  id: string
  kind: 'note' | 'task' | 'event' | 'plan'
  label: string
  meta: string
}

export type ProposedChangeKind =
  | 'create_task'
  | 'schedule_event'
  | 'update_note'
  | 'create_roadmap'
  | 'update_roadmap'
  | 'create_plan'
  | 'update_plan'

export type ProposedChangeStatus = 'pending' | 'approved' | 'dismissed'

export interface AgentProposedChange {
  id: string
  kind: ProposedChangeKind
  title: string
  targetLabel: string
  summary: string
  diffBefore?: string
  diffAfter: string
  status: ProposedChangeStatus
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  /** The agent that wrote or was asked */
  author?: string
  timestamp: string
  content: string
  mentions?: ContextMention[]
  traceSteps?: string[]
  proposals?: AgentProposedChange[]
}

export interface ChatThread {
  id: string
  title: string
  agentId: AgentId
  modelId: string
  thinking: ThinkingLevel
  pinned?: boolean
  updatedLabel: string
  messages: ChatMessage[]
}

export type NotificationKind =
  | 'reminder'
  | 'overdue'
  | 'calendar'
  | 'agent_approval'

export interface NotificationItem {
  id: string
  kind: NotificationKind
  title: string
  detail: string
  timeLabel: string
  read: boolean
  targetView: ViewId
  targetId?: string
  actionLabel?: string
}

export interface ShortcutBinding {
  id: string
  category: 'Navigation' | 'Panels' | 'Editor' | 'Tasks & Calendar' | 'AI Assistant'
  label: string
  keys: string[]
}

export interface UserPreferences {
  editorMaxWidth: 680 | 720 | 780
  editorFontSize: 15 | 16 | 17 | 18
  density: 'compact' | 'comfortable'
  reducedMotion: boolean
  timezone: string
  macosNotifications: boolean
  reminderLeadMinutes: 5 | 15 | 30
  agentWriteApproval: 'always_ask' | 'read_only'
  vaultPath: string
}

export interface CommandAction {
  id: string
  group: 'Navigation' | 'Notes' | 'Tasks' | 'Calendar' | 'AI' | 'Workspace'
  title: string
  subtitle?: string
  shortcut?: string[]
  icon: string
  keywords?: string
  onSelect: () => void
}

export const LAYOUT_LIMITS = {
  titleBarHeight: 44,
  railWidth: 56,
  explorerDefault: 252,
  explorerMin: 208,
  explorerMax: 360,
  assistantDefault: 340,
  assistantMin: 300,
  assistantMax: 520,
  editorWidth: 720,
  editorMaxWidth: 780,
  rowHeight: 34,
} as const
