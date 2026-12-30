/* The rows of every plan but Roadmap, as the vault stores them. `backend/migrations/0006_planning.sql` has the same columns. */

import type { TaskPriority } from '../../design/types'
import type { PlanningTemplateId } from './types'

export type PlanTemplate = Exclude<PlanningTemplateId, 'roadmap'>

export interface PlanRecord {
  id: string
  spaceId: string
  template: PlanTemplate
  title: string
  favorite: boolean
  /** What only one kind of plan needs, such as targets or the place on the board */
  settings: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export interface MindCard {
  id: string
  planId: string
  content: string
  x: number
  y: number
  width: number
  height: number
  color: string | null
  tags: string[]
  noteId: string | null
  taskId: string | null
  eventId: string | null
  createdAt: string
  updatedAt: string
}
export interface MindEdge {
  id: string
  planId: string
  sourceId: string
  targetId: string
  label: string
}

export interface SportDay {
  /** Plan and date */
  id: string
  planId: string
  date: string
  weight: number | null
  /** Milliliters */
  water: number | null
  steps: number | null
  /** Minutes */
  sleep: number | null
  notes: string
}
export interface Workout {
  id: string
  planId: string
  date: string
  title: string
  duration: number | null
  status: 'planned' | 'done' | 'rest'
  taskId: string | null
}
export interface ExerciseSet {
  id: string
  workoutId: string
  exercise: string
  position: number
  repetitions: number | null
  weight: number | null
}
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export interface Meal {
  id: string
  planId: string
  date: string
  mealType: MealType
  name: string
  calories: number | null
  protein: number | null
  carbs: number | null
  fat: number | null
}

export interface Course {
  id: string
  planId: string
  name: string
  term: string
  grade: string
  color: string | null
  icon: string | null
  noteIds: string[]
  taskIds: string[]
}
export interface CourseTopic {
  id: string
  courseId: string
  title: string
  completed: boolean
  position: number
}
export interface CourseSlot {
  id: string
  courseId: string
  kind: 'class' | 'study'
  /** 1 is Monday */
  weekday: number
  startTime: string
  endTime: string
  recurrence: 'weekly' | 'biweekly'
  startDate: string
  endDate: string | null
}
export interface Exam {
  id: string
  courseId: string
  title: string
  date: string
  time: string | null
  topics: string
  result: string
  /** Days before, null for none */
  reminder: number | null
}
export interface StudySession {
  id: string
  courseId: string
  date: string
  startedAt: string
  /** Minutes */
  duration: number
  status: 'done' | 'stopped'
}

export interface Habit {
  id: string
  planId: string
  title: string
  color: string | null
  /** Days of the week, 1 is Monday */
  schedule: number[]
  position: number
  startDate: string
  archivedAt: string | null
}
export interface HabitEntry {
  /** Habit and date */
  id: string
  habitId: string
  date: string
  completed: boolean
  value: number | null
}

export interface Goal {
  id: string
  planId: string
  parentId: string | null
  title: string
  description: string
  startDate: string | null
  dueDate: string | null
  priority: TaskPriority
  status: 'active' | 'paused' | 'done'
  progress: number
  /** Work the progress out from sub-goals, milestones and tasks */
  auto: boolean
  noteIds: string[]
  taskIds: string[]
  position: number
  completedAt: string | null
}
export interface GoalMilestone {
  id: string
  goalId: string
  title: string
  dueDate: string | null
  completed: boolean
  position: number
}

export interface Book {
  id: string
  planId: string
  title: string
  author: string
  /** Id of a stored file */
  cover: string | null
  pagesTotal: number | null
  pagesCurrent: number
  status: 'want' | 'reading' | 'finished'
  rating: number | null
  startedAt: string | null
  finishedAt: string | null
  noteId: string | null
  createdAt: string
}
export interface ReadingEntry {
  id: string
  bookId: string
  date: string
  pagesRead: number
  duration: number | null
}
export interface BookQuote {
  id: string
  bookId: string
  content: string
  page: number | null
  /** The note it was copied to */
  noteId: string | null
  createdAt: string
}

/** What comes first is what the others belong to. */
export interface PlanTables {
  plans: PlanRecord
  mind_cards: MindCard
  mind_edges: MindEdge
  sport_daily: SportDay
  workouts: Workout
  exercise_sets: ExerciseSet
  meals: Meal
  courses: Course
  course_topics: CourseTopic
  course_schedule: CourseSlot
  exams: Exam
  study_sessions: StudySession
  habits: Habit
  habit_entries: HabitEntry
  goals: Goal
  goal_milestones: GoalMilestone
  books: Book
  reading_entries: ReadingEntry
  book_quotes: BookQuote
}

export type Table = keyof PlanTables
export type Records = { [T in Table]: PlanTables[T][] }
export type RecordChange = { [T in Table]: { table: T; record: PlanTables[T] } }[Table]
export interface RecordKey {
  table: Table
  id: string
}

export const noRecords = (): Records => ({
  plans: [],
  mind_cards: [],
  mind_edges: [],
  sport_daily: [],
  workouts: [],
  exercise_sets: [],
  meals: [],
  courses: [],
  course_topics: [],
  course_schedule: [],
  exams: [],
  study_sessions: [],
  habits: [],
  habit_entries: [],
  goals: [],
  goal_milestones: [],
  books: [],
  reading_entries: [],
  book_quotes: [],
})

export const TABLES = Object.keys(noRecords()) as Table[]

/** Which rows go with a deleted one */
const CHILDREN: Partial<Record<Table, [Table, string][]>> = {
  plans: [
    ['mind_cards', 'planId'],
    ['mind_edges', 'planId'],
    ['sport_daily', 'planId'],
    ['workouts', 'planId'],
    ['meals', 'planId'],
    ['courses', 'planId'],
    ['habits', 'planId'],
    ['goals', 'planId'],
    ['books', 'planId'],
  ],
  mind_cards: [
    ['mind_edges', 'sourceId'],
    ['mind_edges', 'targetId'],
  ],
  workouts: [['exercise_sets', 'workoutId']],
  courses: [
    ['course_topics', 'courseId'],
    ['course_schedule', 'courseId'],
    ['exams', 'courseId'],
    ['study_sessions', 'courseId'],
  ],
  habits: [['habit_entries', 'habitId']],
  goals: [
    ['goals', 'parentId'],
    ['goal_milestones', 'goalId'],
  ],
  books: [
    ['reading_entries', 'bookId'],
    ['book_quotes', 'bookId'],
  ],
}

/** The rows and everything that belongs to them */
export function withChildren(records: Records, keys: RecordKey[]): RecordKey[] {
  const found = new Map<string, RecordKey>()
  const visit = (key: RecordKey) => {
    const name = `${key.table}/${key.id}`
    if (found.has(name)) return
    found.set(name, key)
    for (const [table, column] of CHILDREN[key.table] ?? []) {
      for (const row of records[table]) if ((row as unknown as Record<string, unknown>)[column] === key.id) visit({ table, id: row.id })
    }
  }
  keys.forEach(visit)
  return [...found.values()]
}

/** Rows with the given ones added, or put in the place of the old ones */
export function mergeRows<T extends { id: string }>(old: T[], rows: T[]): T[] {
  const fresh = new Map(rows.map((r) => [r.id, r]))
  const kept = old.map((r) => {
    const next = fresh.get(r.id)
    fresh.delete(r.id)
    return next ?? r
  })
  return [...kept, ...fresh.values()]
}

export function dropRows(records: Records, keys: RecordKey[]): Records {
  const next = { ...records }
  for (const table of new Set(keys.map((k) => k.table))) {
    const gone = new Set(keys.filter((k) => k.table === table).map((k) => k.id))
    Object.assign(next, { [table]: records[table].filter((r) => !gone.has(r.id)) })
  }
  return next
}
