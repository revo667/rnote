import type { TaskItem } from '../../../design/types'
import { addDays, daysBetween, systemTimezone, todayIn } from '../../../domain/dates'
import type {
  RoadmapDependency,
  RoadmapDocument,
  RoadmapMilestone,
  RoadmapStage,
  RoadmapStatus,
  RoadmapStatusKind,
  RoadmapTemplate,
} from './types'

const DEFAULT_STATUS_SEEDS: Array<{
  key: string
  name: string
  kind: RoadmapStatusKind
}> = [
  { key: 'backlog', name: 'Backlog', kind: 'backlog' },
  { key: 'active', name: 'In Progress', kind: 'active' },
  { key: 'review', name: 'Review', kind: 'review' },
  { key: 'done', name: 'Done', kind: 'done' },
]

export const ROADMAP_TEMPLATES: RoadmapTemplate[] = [
  {
    id: 'blank',
    code: '01',
    name: 'Blank Roadmap',
    category: 'system',
    tagline: 'Clean slate with four customizable status columns',
    summary:
      'Start from an empty canvas with Backlog, In Progress, Review, and Done statuses ready for your own stages and milestones.',
    horizonLabel: 'Flexible horizon',
    defaultScale: 'month',
    statuses: DEFAULT_STATUS_SEEDS,
    stages: [
      {
        key: 'phase-1',
        title: 'Phase 01 — Foundation',
        description: 'Define scope, success criteria, and core constraints.',
        statusKey: 'active',
        priority: 'high',
        startOffsetDays: 0,
        durationDays: 14,
        progress: 20,
        tags: ['foundation'],
      },
    ],
    milestones: [],
  },
  {
    id: 'product',
    code: '02',
    name: 'Product Development',
    category: 'system',
    tagline: 'Research, design system, engineering phases & release gate',
    summary:
      'End-to-end software delivery structure with nested engineering sub-stages, dependency chains, and a formal release milestone.',
    horizonLabel: '16–20 weeks',
    defaultScale: 'month',
    statuses: DEFAULT_STATUS_SEEDS,
    stages: [
      {
        key: 'research',
        title: 'Phase 01 — Research',
        description: 'User interviews, competitive audit, and core architectural constraints.',
        statusKey: 'done',
        priority: 'high',
        startOffsetDays: -35,
        durationDays: 16,
        progress: 100,
        tags: ['research', 'product'],
      },
      {
        key: 'research-market',
        parentKey: 'research',
        title: 'Market research',
        description: 'Evaluate local-first knowledge tools and workflow friction points.',
        statusKey: 'done',
        priority: 'medium',
        startOffsetDays: -35,
        durationDays: 8,
        progress: 100,
        tags: ['research'],
      },
      {
        key: 'research-def',
        parentKey: 'research',
        title: 'Product definition',
        description: 'Lock v1 scope, data ownership principles, and offline guarantees.',
        statusKey: 'done',
        priority: 'high',
        startOffsetDays: -27,
        durationDays: 8,
        progress: 100,
        dependsOnKeys: ['research-market'],
        tags: ['product'],
      },
      {
        key: 'design',
        title: 'Phase 02 — Design',
        description: 'Cobalt engraving identity, typography scale, and four-zone shell.',
        statusKey: 'done',
        priority: 'high',
        startOffsetDays: -18,
        durationDays: 18,
        progress: 100,
        dependsOnKeys: ['research'],
        tags: ['design'],
      },
      {
        key: 'design-sys',
        parentKey: 'design',
        title: 'Design system',
        description: 'Semantic tokens, Midnight Ink & Archival Paper themes, icon grid.',
        statusKey: 'done',
        priority: 'high',
        startOffsetDays: -18,
        durationDays: 9,
        progress: 100,
        tags: ['design'],
      },
      {
        key: 'design-ui',
        parentKey: 'design',
        title: 'Interface',
        description: 'Interactive screens, keyboard ergonomics, and responsive split panes.',
        statusKey: 'done',
        priority: 'high',
        startOffsetDays: -9,
        durationDays: 9,
        progress: 100,
        dependsOnKeys: ['design-sys'],
        tags: ['ux'],
      },
      {
        key: 'dev',
        title: 'Phase 03 — Development',
        description: 'Rust workspace, SQLite FTS5 engine, Sync, and Planning templates.',
        statusKey: 'active',
        priority: 'urgent',
        startOffsetDays: 0,
        durationDays: 36,
        progress: 45,
        dependsOnKeys: ['design'],
        tags: ['rust', 'frontend'],
      },
      {
        key: 'dev-backend',
        parentKey: 'dev',
        title: 'Backend',
        description: 'SQLite schema, bidirectional wiki links, and CLI agent drivers.',
        statusKey: 'done',
        priority: 'urgent',
        startOffsetDays: 0,
        durationDays: 12,
        progress: 100,
        tags: ['rust', 'sqlite'],
      },
      {
        key: 'dev-sync',
        parentKey: 'dev',
        title: 'Sync',
        description: 'Encrypted snapshot backups and conflict-safe vault portability.',
        statusKey: 'active',
        priority: 'high',
        startOffsetDays: 12,
        durationDays: 12,
        progress: 45,
        dependsOnKeys: ['dev-backend'],
        tags: ['sync'],
      },
      {
        key: 'dev-planning',
        parentKey: 'dev',
        title: 'Planning',
        description: 'Mindnotes, structured habit/goal plans, and 4-view Roadmap workspace.',
        statusKey: 'backlog',
        priority: 'high',
        startOffsetDays: 22,
        durationDays: 14,
        progress: 10,
        dependsOnKeys: ['dev-backend'],
        tags: ['planning'],
      },
      {
        key: 'testing',
        title: 'Phase 04 — Testing',
        description: 'End-to-end visual verification, offline durability, and macOS bundle.',
        statusKey: 'review',
        priority: 'high',
        startOffsetDays: 36,
        durationDays: 16,
        progress: 0,
        dependsOnKeys: ['dev'],
        tags: ['qa'],
      },
      {
        key: 'mobile',
        title: 'Phase 05 — Mobile',
        description: 'Companion iOS & iPadOS vault reader and quick capture client.',
        statusKey: 'backlog',
        priority: 'medium',
        startOffsetDays: 56,
        durationDays: 28,
        progress: 0,
        dependsOnKeys: ['testing'],
        tags: ['mobile'],
      },
    ],
    milestones: [
      {
        title: 'First release',
        offsetDays: 52,
        stageKey: 'testing',
        description: 'Signed macOS desktop bundle (`rnote.app`) ready for daily use.',
      },
    ],
  },
  {
    id: 'learning',
    code: '03',
    name: 'Learning Roadmap',
    category: 'system',
    tagline: '90-day structured skill mastery with practice projects',
    summary:
      'Break a complex technical or creative discipline into foundational theory, deliberate practice projects, and synthesis checkpoints.',
    horizonLabel: '90 days',
    defaultScale: 'week',
    statuses: [
      { key: 'backlog', name: 'Queued', kind: 'backlog' },
      { key: 'active', name: 'Studying', kind: 'active' },
      { key: 'review', name: 'Practicing', kind: 'review' },
      { key: 'done', name: 'Mastered', kind: 'done' },
    ],
    stages: [
      {
        key: 'foundations',
        title: 'Weeks 1–3 · Core Mental Models',
        description: 'Primary textbook chapters, syntax drills, and daily flash summaries.',
        statusKey: 'active',
        priority: 'high',
        startOffsetDays: 0,
        durationDays: 21,
        progress: 35,
        tags: ['study', 'foundations'],
      },
      {
        key: 'guided-build',
        title: 'Weeks 4–7 · Guided Architecture Lab',
        description: 'Build a real CLI + SQLite tool applying ownership, concurrency, and testing.',
        statusKey: 'backlog',
        priority: 'high',
        startOffsetDays: 21,
        durationDays: 28,
        progress: 0,
        dependsOnKeys: ['foundations'],
        tags: ['practice'],
      },
      {
        key: 'capstone',
        title: 'Weeks 8–12 · Independent Capstone',
        description: 'Ship an original open-source project and write an architectural retrospective note.',
        statusKey: 'backlog',
        priority: 'urgent',
        startOffsetDays: 49,
        durationDays: 35,
        progress: 0,
        dependsOnKeys: ['guided-build'],
        tags: ['capstone'],
      },
    ],
    milestones: [
      {
        title: 'Day 30 Benchmark',
        offsetDays: 30,
        stageKey: 'guided-build',
        description: 'Complete foundational exercises without reference hints.',
      },
      {
        title: 'Capstone Published',
        offsetDays: 84,
        stageKey: 'capstone',
        description: 'Public repository + synthesis note completed.',
      },
    ],
  },
  {
    id: 'career',
    code: '04',
    name: 'Career Roadmap',
    category: 'system',
    tagline: 'Skill positioning, high-impact artifacts & role transition',
    summary:
      'Map competencies, portfolio evidence, leadership scope, and interview readiness across a deliberate 6-month trajectory.',
    horizonLabel: '6 months',
    defaultScale: 'month',
    statuses: DEFAULT_STATUS_SEEDS,
    stages: [
      {
        key: 'audit',
        title: 'Stage 01 — Baseline & Gap Audit',
        description: 'Document current impact, target role expectations, and missing technical proofs.',
        statusKey: 'done',
        priority: 'high',
        startOffsetDays: -14,
        durationDays: 14,
        progress: 100,
        tags: ['career'],
      },
      {
        key: 'artifacts',
        title: 'Stage 02 — High-Leverage Deliverables',
        description: 'Lead one cross-cutting architecture initiative and publish design docs.',
        statusKey: 'active',
        priority: 'urgent',
        startOffsetDays: 0,
        durationDays: 45,
        progress: 30,
        dependsOnKeys: ['audit'],
        tags: ['impact', 'portfolio'],
      },
      {
        key: 'transition',
        title: 'Stage 03 — Applications & Loops',
        description: 'System design preparation, peer mock sessions, and target conversations.',
        statusKey: 'backlog',
        priority: 'high',
        startOffsetDays: 45,
        durationDays: 35,
        progress: 0,
        dependsOnKeys: ['artifacts'],
        tags: ['interviews'],
      },
    ],
    milestones: [
      {
        title: 'Portfolio & Case Studies Ready',
        offsetDays: 45,
        stageKey: 'artifacts',
      },
    ],
  },
  {
    id: 'startup',
    code: '05',
    name: 'Startup Roadmap',
    category: 'system',
    tagline: 'From problem validation to private beta and launch',
    summary:
      'Keep customer discovery, MVP build, design partner onboarding, and launch metrics aligned on a single timeline.',
    horizonLabel: '1 quarter',
    defaultScale: 'week',
    statuses: DEFAULT_STATUS_SEEDS,
    stages: [
      {
        key: 'discovery',
        title: '01 · Problem Discovery (15 Interviews)',
        description: 'Validate acute workflow pain before writing production infrastructure.',
        statusKey: 'active',
        priority: 'urgent',
        startOffsetDays: 0,
        durationDays: 14,
        progress: 50,
        tags: ['discovery'],
      },
      {
        key: 'mvp',
        title: '02 · Focused Core MVP',
        description: 'Build only the irreducible daily loop required by first 5 design partners.',
        statusKey: 'backlog',
        priority: 'urgent',
        startOffsetDays: 14,
        durationDays: 28,
        progress: 0,
        dependsOnKeys: ['discovery'],
        tags: ['mvp'],
      },
      {
        key: 'beta',
        title: '03 · Design Partner Cohort',
        description: 'Weekly retention measurement, onboarding polish, and pricing validation.',
        statusKey: 'backlog',
        priority: 'high',
        startOffsetDays: 42,
        durationDays: 21,
        progress: 0,
        dependsOnKeys: ['mvp'],
        tags: ['beta'],
      },
    ],
    milestones: [
      {
        title: 'First 5 Active Design Partners',
        offsetDays: 44,
        stageKey: 'beta',
      },
      {
        title: 'Public Launch',
        offsetDays: 65,
        stageKey: 'beta',
      },
    ],
  },
  {
    id: 'personal',
    code: '06',
    name: 'Personal Development',
    category: 'system',
    tagline: 'Sustainable energy, deep reading & creative output',
    summary:
      'Balance health habits, intellectual curiosity, and creative projects without turning life into a cluttered dashboard.',
    horizonLabel: '12 weeks',
    defaultScale: 'week',
    statuses: [
      { key: 'backlog', name: 'Planned', kind: 'backlog' },
      { key: 'active', name: 'Practicing', kind: 'active' },
      { key: 'review', name: 'Reflecting', kind: 'review' },
      { key: 'done', name: 'Integrated', kind: 'done' },
    ],
    stages: [
      {
        key: 'rhythm',
        title: 'Phase 01 — Morning Focus & Sleep Rhythm',
        description: 'Protect first 90 minutes offline for writing and deep reading.',
        statusKey: 'active',
        priority: 'high',
        startOffsetDays: 0,
        durationDays: 28,
        progress: 40,
        tags: ['routine', 'focus'],
      },
      {
        key: 'creative',
        title: 'Phase 02 — Long-Form Essay Series',
        description: 'Draft and publish three researched essays from vault reading notes.',
        statusKey: 'backlog',
        priority: 'medium',
        startOffsetDays: 21,
        durationDays: 42,
        progress: 0,
        dependsOnKeys: ['rhythm'],
        tags: ['writing'],
      },
    ],
    milestones: [
      {
        title: 'Quarterly Reflection Review',
        offsetDays: 63,
        stageKey: 'creative',
      },
    ],
  },
  {
    id: 'yearly',
    code: '07',
    name: 'Yearly Roadmap',
    category: 'system',
    tagline: 'Four-quarter strategic horizon with mid-year review',
    summary:
      'Map annual themes across Q1–Q4 quarters with clear checkpoints so daily notes and weekly tasks connect to long-range intent.',
    horizonLabel: '12 months',
    defaultScale: 'year',
    statuses: DEFAULT_STATUS_SEEDS,
    stages: [
      {
        key: 'q1',
        title: 'Q1 — Architecture & Foundations',
        description: 'Establish systems, core habits, and baseline deliverables.',
        statusKey: 'active',
        priority: 'high',
        startOffsetDays: 0,
        durationDays: 85,
        progress: 25,
        tags: ['q1'],
      },
      {
        key: 'q2',
        title: 'Q2 — Deep Execution',
        description: 'Ship primary flagship project and validate real-world adoption.',
        statusKey: 'backlog',
        priority: 'high',
        startOffsetDays: 86,
        durationDays: 90,
        progress: 0,
        dependsOnKeys: ['q1'],
        tags: ['q2'],
      },
      {
        key: 'q3',
        title: 'Q3 — Expansion & Refinement',
        description: 'Broaden ecosystem integrations, performance, and secondary goals.',
        statusKey: 'backlog',
        priority: 'medium',
        startOffsetDays: 177,
        durationDays: 90,
        progress: 0,
        dependsOnKeys: ['q2'],
        tags: ['q3'],
      },
      {
        key: 'q4',
        title: 'Q4 — Consolidation & Annual Archive',
        description: 'Close open loops, document lessons, and prepare next year’s vault.',
        statusKey: 'backlog',
        priority: 'medium',
        startOffsetDays: 268,
        durationDays: 88,
        progress: 0,
        dependsOnKeys: ['q3'],
        tags: ['q4'],
      },
    ],
    milestones: [
      {
        title: 'Mid-Year Calibration',
        offsetDays: 176,
        stageKey: 'q2',
      },
      {
        title: 'Year-End Synthesis',
        offsetDays: 356,
        stageKey: 'q4',
      },
    ],
  },
]

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Instantiates a complete `RoadmapDocument` from any system or custom template.
 */
export function instantiateRoadmapTemplate(
  template: RoadmapTemplate,
  options?: {
    id?: string
    spaceId?: string
    title?: string
    anchorDate?: string
  },
): RoadmapDocument {
  const roadmapId = options?.id ?? makeId('roadmap')
  const spaceId = options?.spaceId ?? 'space-work'
  const anchor = options?.anchorDate ?? todayIn(systemTimezone())
  const nowIso = new Date().toISOString()

  const statusIdByKey = new Map<string, string>()
  const statuses: RoadmapStatus[] = template.statuses.map((seed, idx) => {
    const id = `${roadmapId}-status-${seed.key}`
    statusIdByKey.set(seed.key, id)
    return {
      id,
      roadmapId,
      name: seed.name,
      kind: seed.kind,
      order: idx + 1,
    }
  })

  const fallbackStatusId = statuses[0]?.id ?? `${roadmapId}-status-backlog`
  const stageIdByKey = new Map<string, string>()
  for (const seed of template.stages) {
    stageIdByKey.set(seed.key, makeId('stage'))
  }

  const stages: RoadmapStage[] = template.stages.map((seed, idx) => {
    const id = stageIdByKey.get(seed.key)!
    const statusId = statusIdByKey.get(seed.statusKey) ?? fallbackStatusId
    const statusObj = statuses.find((s) => s.id === statusId)
    const startDate =
      seed.startOffsetDays !== null ? addDays(anchor, seed.startOffsetDays) : null
    const endDate =
      startDate !== null && seed.durationDays !== null
        ? addDays(startDate, Math.max(1, seed.durationDays))
        : null

    return {
      id,
      roadmapId,
      parentId: seed.parentKey ? (stageIdByKey.get(seed.parentKey) ?? null) : null,
      title: seed.title,
      description: seed.description,
      statusId,
      priority: seed.priority,
      startDate,
      endDate,
      completedAt: statusObj?.kind === 'done' ? nowIso : null,
      progress: statusObj?.kind === 'done' ? 100 : seed.progress,
      order: idx + 1,
      taskIds: [],
      noteIds: [],
      dependencyIds: (seed.dependsOnKeys ?? [])
        .map((k) => stageIdByKey.get(k))
        .filter((v): v is string => Boolean(v)),
      tags: seed.tags ?? [],
    }
  })

  const milestones: RoadmapMilestone[] = template.milestones.map((m) => ({
    id: makeId('ms'),
    roadmapId,
    title: m.title,
    targetDate: addDays(anchor, m.offsetDays),
    completedAt: null,
    stageId: m.stageKey ? (stageIdByKey.get(m.stageKey) ?? null) : null,
    description: m.description,
  }))

  return {
    id: roadmapId,
    spaceId,
    title: options?.title?.trim() || template.name,
    subtitle: template.tagline,
    description: template.summary,
    favorite: false,
    templateId: template.id,
    defaultView: 'timeline',
    scale: template.defaultScale,
    createdAt: nowIso,
    updatedAt: nowIso,
    statuses,
    stages,
    milestones,
  }
}

/**
 * Saves an existing `RoadmapDocument` structure as a reusable user `RoadmapTemplate`.
 */
export function createTemplateFromRoadmap(
  roadmap: RoadmapDocument,
  meta: { name: string; summary?: string },
): RoadmapTemplate {
  const datedStarts = roadmap.stages
    .map((s) => s.startDate)
    .filter((d): d is string => Boolean(d))
    .sort()
  const anchor = datedStarts[0] ?? todayIn(systemTimezone())

  const statusKeyById = new Map<string, string>()
  const statuses = [...roadmap.statuses]
    .sort((a, b) => a.order - b.order)
    .map((st, idx) => {
      const key = `custom-st-${idx + 1}`
      statusKeyById.set(st.id, key)
      return {
        key,
        name: st.name,
        kind: st.kind,
      }
    })

  const stageKeyById = new Map<string, string>()
  const orderedStages = [...roadmap.stages].sort((a, b) => a.order - b.order)
  orderedStages.forEach((st, idx) => {
    stageKeyById.set(st.id, `stage-${idx + 1}`)
  })

  return {
    id: makeId('tpl-user'),
    code: 'USR',
    name: meta.name.trim() || `${roadmap.title} Template`,
    category: 'custom',
    tagline: `${orderedStages.length} ${orderedStages.length === 1 ? 'stage' : 'stages'} · ${roadmap.milestones.length} ${roadmap.milestones.length === 1 ? 'milestone' : 'milestones'}`,
    summary:
      meta.summary?.trim() ||
      roadmap.description ||
      `Saved custom structure from "${roadmap.title}".`,
    horizonLabel: 'Custom template',
    defaultScale: roadmap.scale ?? 'month',
    statuses,
    stages: orderedStages.map((st) => ({
      key: stageKeyById.get(st.id)!,
      parentKey: st.parentId ? (stageKeyById.get(st.parentId) ?? null) : null,
      title: st.title,
      description: st.description,
      statusKey: statusKeyById.get(st.statusId) ?? statuses[0]?.key ?? 'backlog',
      priority: st.priority,
      startOffsetDays: st.startDate ? daysBetween(anchor, st.startDate) : null,
      durationDays:
        st.startDate && st.endDate
          ? Math.max(1, daysBetween(st.startDate, st.endDate))
          : null,
      progress: 0,
      dependsOnKeys: st.dependencyIds
        .map((depId) => stageKeyById.get(depId))
        .filter((v): v is string => Boolean(v)),
      tags: [...st.tags],
    })),
    milestones: roadmap.milestones.map((ms) => ({
      title: ms.title,
      offsetDays: daysBetween(anchor, ms.targetDate),
      stageKey: ms.stageId ? (stageKeyById.get(ms.stageId) ?? null) : null,
      description: ms.description,
    })),
  }
}

/* -------------------------------------------------------------------------- */
/* Graph Integrity (Cycle Prevention) & Automatic Progress Rollup             */
/* -------------------------------------------------------------------------- */

/**
 * Returns `true` if adding `candidatePredecessorId -> targetStageId`
 * (`targetStage` depends on `candidatePredecessor`) creates a cycle.
 */
export function wouldCreateDependencyCycle(
  stages: RoadmapStage[],
  targetStageId: string,
  candidatePredecessorId: string,
): boolean {
  if (targetStageId === candidatePredecessorId) return true
  const byId = new Map(stages.map((s) => [s.id, s]))

  // Walk backwards through `candidatePredecessorId`'s transitive dependencies.
  // If `targetStageId` is reachable, linking `candidatePredecessorId` to `targetStageId` closes a cycle.
  const visited = new Set<string>()
  const stack = [candidatePredecessorId]

  while (stack.length > 0) {
    const currentId = stack.pop()!
    if (currentId === targetStageId) return true
    if (visited.has(currentId)) continue
    visited.add(currentId)
    const node = byId.get(currentId)
    if (node) {
      for (const depId of node.dependencyIds) {
        if (!visited.has(depId)) stack.push(depId)
      }
    }
  }
  return false
}

export function listRoadmapDependencies(roadmap: RoadmapDocument): RoadmapDependency[] {
  const edges: RoadmapDependency[] = []
  for (const stage of roadmap.stages) {
    for (const fromId of stage.dependencyIds) {
      edges.push({
        id: `${fromId}->${stage.id}`,
        roadmapId: roadmap.id,
        fromStageId: fromId,
        toStageId: stage.id,
      })
    }
  }
  return edges
}

export function isStageCompleted(
  stage: RoadmapStage,
  statuses: RoadmapStatus[],
): boolean {
  if (stage.completedAt) return true
  const st = statuses.find((s) => s.id === stage.statusId)
  return st?.kind === 'done'
}

export function isStageOverdue(
  stage: RoadmapStage,
  statuses: RoadmapStatus[],
  todayDate: string,
): boolean {
  if (!stage.endDate) return false
  if (isStageCompleted(stage, statuses)) return false
  return stage.endDate < todayDate
}

export function computeStageProgress(
  stage: RoadmapStage,
  allStages: RoadmapStage[],
  tasks: TaskItem[],
  statuses: RoadmapStatus[],
  depth = 0,
): number {
  if (isStageCompleted(stage, statuses)) return 100

  // 1. Roll up linked vault tasks when present
  if (stage.taskIds.length > 0 && tasks.length > 0) {
    const linked = tasks.filter((t) => stage.taskIds.includes(t.id))
    if (linked.length > 0) {
      const done = linked.filter((t) => t.completed).length
      return Math.round((done / linked.length) * 100)
    }
  }

  // 2. Roll up child sub-stages when present
  if (depth < 5) {
    const children = allStages.filter((s) => s.parentId === stage.id)
    if (children.length > 0) {
      const sum = children.reduce(
        (acc, child) =>
          acc + computeStageProgress(child, allStages, tasks, statuses, depth + 1),
        0,
      )
      return Math.round(sum / children.length)
    }
  }

  return Math.max(0, Math.min(100, Math.round(stage.progress)))
}

export function computeRoadmapProgress(
  roadmap: RoadmapDocument,
  tasks: TaskItem[] = [],
): number {
  const roots = roadmap.stages.filter((s) => s.parentId === null)
  const pool = roots.length > 0 ? roots : roadmap.stages
  if (pool.length === 0) return 0
  const total = pool.reduce(
    (sum, st) =>
      sum + computeStageProgress(st, roadmap.stages, tasks, roadmap.statuses),
    0,
  )
  return Math.round(total / pool.length)
}

export const SAMPLE_RNOTE_ROADMAP: RoadmapDocument = instantiateRoadmapTemplate(
  ROADMAP_TEMPLATES.find((t) => t.id === 'product')!,
  {
    id: 'roadmap-rnote-dev',
    spaceId: 'space-work',
    title: 'rnote Development',
    anchorDate: '2026-12-18',
  },
)
