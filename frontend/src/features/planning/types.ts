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
} from './roadmap/types'

export type PlanningTemplateId =
  | 'mindnotes'
  | 'sport'
  | 'academic'
  | 'habit'
  | 'goals'
  | 'reading'
  | 'roadmap'

export type PlanningGalleryTab = 'all' | 'templates' | 'favorites'

export interface PlanningTemplateMeta {
  id: PlanningTemplateId
  code: string
  name: string
  tagline: string
  description: string
  icon: string
}

export interface PlanningDocument {
  id: string
  spaceId: string
  templateId: PlanningTemplateId
  title: string
  summary: string
  favorite: boolean
  archived?: boolean
  progress: number
  createdAt: string
  updatedAt: string
  updatedLabel?: string
  linkedNoteIds: string[]
  linkedTaskIds: string[]
  tags: string[]
}

export const PLANNING_TEMPLATE_CATALOG: PlanningTemplateMeta[] = [
  {
    id: 'mindnotes',
    code: '01',
    name: 'Mindnotes',
    tagline: 'Freeform spatial canvas',
    description: 'Capture fleeting ideas, cluster cards, and promote clusters into notes or roadmap stages.',
    icon: 'ideas',
  },
  {
    id: 'sport',
    code: '02',
    name: 'Sport Plan',
    tagline: 'Training & nutrition cadence',
    description: 'Weekly training blocks, progressive overload logs, recovery, and nutrition targets.',
    icon: 'health',
  },
  {
    id: 'academic',
    code: '03',
    name: 'Academic Plan',
    tagline: 'Courses, readings & exams',
    description: 'Syllabus milestones, seminar notes, assignment deadlines, and exam preparation.',
    icon: 'school',
  },
  {
    id: 'habit',
    code: '04',
    name: 'Habit Tracker',
    tagline: 'Daily rituals & streaks',
    description: 'Quiet daily check-ins linked directly to your Today brief and weekly review.',
    icon: 'tasks',
  },
  {
    id: 'goals',
    code: '05',
    name: 'Goals',
    tagline: 'Outcome-driven horizons',
    description: 'Quarterly and personal targets broken into measurable outcomes and review notes.',
    icon: 'goals',
  },
  {
    id: 'reading',
    code: '06',
    name: 'Reading',
    tagline: 'Library & reading notes',
    description: 'Track active books, reading progress, marginalia, and bidirectional literature notes.',
    icon: 'books',
  },
  {
    id: 'roadmap',
    code: '07',
    name: 'Roadmap',
    tagline: 'Staged timelines, boards & dependencies',
    description: 'Plan multi-phase projects, learning paths, and launches across Timeline, Board, List, and Progress views.',
    icon: 'travel',
  },
]

export type {
  RoadmapDocument,
  RoadmapMilestone,
  RoadmapScale,
  RoadmapStage,
  RoadmapStatus,
  RoadmapStatusKind,
  RoadmapTemplate,
  RoadmapViewMode,
  RoadmapViewProps,
}
