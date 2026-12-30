import type { TaskItem } from '../../design/types'
import { bookProgress, doneDays, goalProgress, isDue } from './logic'
import type { PlanRecord, Records } from './records'
import { computeRoadmapProgress } from './roadmap/templates'
import type { RoadmapDocument } from './roadmap/types'
import { PLANNING_TEMPLATE_CATALOG, type PlanningTemplateId } from './types'

/** Either kind of plan, as lists show it */
export interface PlanItem {
  id: string
  spaceId: string
  template: PlanningTemplateId
  /** Name of the template */
  kind: string
  title: string
  favorite: boolean
  updatedAt: string
}

const nameOf = (id: PlanningTemplateId) => PLANNING_TEMPLATE_CATALOG.find((t) => t.id === id)!.name

export function planItems(plans: PlanRecord[], roadmaps: RoadmapDocument[]): PlanItem[] {
  return [
    ...plans.map(({ id, spaceId, template, title, favorite, updatedAt }) => ({ id, spaceId, template, kind: nameOf(template), title: title || `Untitled ${nameOf(template)}`, favorite, updatedAt })),
    ...roadmaps.map(({ id, spaceId, title, favorite, updatedAt }) => ({ id, spaceId, template: 'roadmap' as const, kind: 'Roadmap', title: title || 'Untitled roadmap', favorite: !!favorite, updatedAt })),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

const count = (n: number, one: string, more = one + 's') => `${n} ${n === 1 ? one : more}`
const average = (all: number[]) => (all.length ? `${Math.round(all.reduce((a, b) => a + b, 0) / all.length)}%` : '')

/** What a list says about a plan: how much is in it, and how far it is */
export function planFacts(plan: PlanItem, records: Records, roadmaps: RoadmapDocument[], tasks: TaskItem[], today: string): [string, string] {
  const own = <T extends { planId: string }>(rows: T[]) => rows.filter((r) => r.planId === plan.id)
  switch (plan.template) {
    case 'roadmap': {
      const roadmap = roadmaps.find((r) => r.id === plan.id)
      return roadmap ? [count(roadmap.stages.length, 'stage'), `${computeRoadmapProgress(roadmap, tasks)}%`] : ['', '']
    }
    case 'mindnotes':
      return [count(own(records.mind_cards).length, 'card'), '']
    case 'sport':
      return [count(own(records.workouts).filter((w) => w.status === 'done').length, 'workout') + ' done', '']
    case 'academic': {
      const courses = own(records.courses)
      const topics = records.course_topics.filter((t) => courses.some((c) => c.id === t.courseId))
      return [count(courses.length, 'course'), average(topics.map((t) => (t.completed ? 100 : 0)))]
    }
    case 'habit': {
      const due = own(records.habits).filter((h) => !h.archivedAt && isDue(h, today))
      return [`${due.filter((h) => doneDays(h.id, records.habit_entries).has(today)).length} of ${due.length} today`, '']
    }
    case 'goals': {
      const goals = own(records.goals).filter((g) => !g.parentId)
      return [count(goals.length, 'goal'), average(goals.map((g) => goalProgress(g, records, tasks)))]
    }
    case 'reading': {
      const reading = own(records.books).filter((b) => b.status === 'reading')
      return [`${count(reading.length, 'book')} open`, average(reading.flatMap((b) => bookProgress(b) ?? []))]
    }
  }
}
