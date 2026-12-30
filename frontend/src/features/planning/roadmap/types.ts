import type { ReactNode } from 'react'
import type {
  CalendarEventItem,
  NoteAttachment,
  NoteDocument,
  TaskItem,
  TaskPriority,
  ViewState,
} from '../../../design/types'

export type RoadmapViewMode =
  | 'timeline'
  | 'board'
  | 'list'
  | 'progress'

export type RoadmapScale =
  | 'day'
  | 'week'
  | 'month'
  | 'year'

export type RoadmapStatusKind =
  | 'backlog'
  | 'active'
  | 'review'
  | 'done'

export interface RoadmapStatus {
  id: string
  roadmapId: string
  name: string
  kind: RoadmapStatusKind
  order: number
  color?: string | null
}

export interface RoadmapStage {
  id: string
  roadmapId: string
  parentId: string | null
  title: string
  description: string
  statusId: string
  priority: TaskPriority
  startDate: string | null
  endDate: string | null
  completedAt: string | null
  progress: number
  order: number
  taskIds: string[]
  noteIds: string[]
  dependencyIds: string[]
  tags: string[]
  attachments?: NoteAttachment[]
}

export interface RoadmapMilestone {
  id: string
  roadmapId: string
  title: string
  targetDate: string
  completedAt: string | null
  stageId: string | null
  description?: string
  noteIds?: string[]
  notifyBeforeDays?: number
}

export interface RoadmapDependency {
  id: string
  roadmapId: string
  fromStageId: string
  toStageId: string
}

export interface RoadmapDocument {
  id: string
  spaceId: string
  title: string
  subtitle?: string
  description?: string
  favorite?: boolean
  templateId?: string
  defaultView?: RoadmapViewMode
  scale?: RoadmapScale
  createdAt: string
  updatedAt: string
  statuses: RoadmapStatus[]
  stages: RoadmapStage[]
  milestones: RoadmapMilestone[]
}

export interface RoadmapTemplateStageSeed {
  key: string
  parentKey?: string | null
  title: string
  description: string
  statusKey: string
  priority: TaskPriority
  startOffsetDays: number | null
  durationDays: number | null
  progress: number
  dependsOnKeys?: string[]
  tags?: string[]
}

export interface RoadmapTemplateMilestoneSeed {
  title: string
  offsetDays: number
  stageKey?: string | null
  description?: string
}

export interface RoadmapTemplate {
  id: string
  code: string
  name: string
  category: 'system' | 'custom'
  tagline: string
  summary: string
  horizonLabel: string
  defaultScale: RoadmapScale
  statuses: Array<{
    key: string
    name: string
    kind: RoadmapStatusKind
  }>
  stages: RoadmapTemplateStageSeed[]
  milestones: RoadmapTemplateMilestoneSeed[]
}

export interface RoadmapViewProps {
  roadmap: RoadmapDocument
  tasks?: TaskItem[]
  notes?: NoteDocument[]
  events?: CalendarEventItem[]
  state?: ViewState
  todayDate?: string
  initialMode?: RoadmapViewMode
  customTemplates?: RoadmapTemplate[]
  coverArtwork?: ReactNode
  onChange: (next: RoadmapDocument) => void
  onOpenNote?: (noteId: string) => void
  onOpenTask?: (taskId: string) => void
  /** Stores the file and answers with what the stage keeps of it, or null when that failed */
  onAttachFile?: (file: File) => Promise<NoteAttachment | null>
  onAddAttachment?: (stageId: string, attachment: NoteAttachment) => void
  onOpenAttachment?: (attachmentId: string) => void
  onToggleTask?: (taskId: string) => void
  onCreateLinkedTask?: (stageId: string, title: string) => Promise<boolean>
  onOpenCalendarDate?: (date: string) => void
  onSaveCustomTemplate?: (template: RoadmapTemplate) => void
  onDeleteCustomTemplate?: (templateId: string) => void
  onGenerateWithAI?: (promptHint?: string) => void
  onBack?: () => void
  onRetry?: () => void
}
