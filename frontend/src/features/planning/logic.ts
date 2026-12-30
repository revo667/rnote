/* What the plans work out from their records. Nothing here touches the screen or the store. */

import type { CalendarEventItem, TaskItem } from '../../design/types'
import { addDays, addMonths, daysBetween, monday } from '../../domain/dates'
import type { Book, CourseSlot, CourseTopic, Goal, Habit, HabitEntry, Meal, PlanRecord, ReadingEntry, Records } from './records'

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** 1 is Monday */
export const weekdayOf = (day: string) => daysBetween(monday(day), day) + 1

export const daysFrom = (first: string, count: number) => Array.from({ length: Math.max(0, count) }, (_, i) => addDays(first, i))
export const weekOf = (day: string) => daysFrom(monday(day), 7)

export const sum = <T>(items: T[], of: (item: T) => number | null) => items.reduce((n, x) => n + (of(x) ?? 0), 0)
export const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits
export const hours = (minutes: number) => (minutes < 60 ? `${Math.round(minutes)} min` : `${round(minutes / 60)} h`)

/** Text from a number field: empty is nothing, anything that is not a number stays out */
export function numberOf(text: string, whole = false): number | null {
  const n = Number(text.trim().replace(',', '.'))
  if (!text.trim() || !Number.isFinite(n) || n < 0) return null
  return whole ? Math.round(n) : n
}

/* ---- Habits ---- */

export const entryId = (habitId: string, day: string) => `${habitId}:${day}`
export const dayId = (planId: string, day: string) => `${planId}:${day}`

export const isDue = (habit: Habit, day: string) => day >= habit.startDate && habit.schedule.includes(weekdayOf(day))

export const doneDays = (habitId: string, entries: HabitEntry[]) => new Set(entries.filter((e) => e.habitId === habitId && e.completed).map((e) => e.date))

/** Counted in days the habit was due. Today counts once it is done and breaks nothing before that. */
export function streaks(habit: Habit, done: Set<string>, today: string): { current: number; longest: number } {
  const first = [habit.startDate, ...done].sort()[0]
  let [run, longest] = [0, 0]
  for (let day = first; day <= today; day = addDays(day, 1)) {
    if (done.has(day)) longest = Math.max(longest, ++run)
    else if (isDue(habit, day) && day !== today) run = 0
  }
  return { current: run, longest }
}

/** Percent of the due days from `from` to `to` that were done. Null when none was due. */
export function habitRate(habit: Habit, done: Set<string>, from: string, to: string): number | null {
  const due = daysFrom(from, daysBetween(from, to) + 1).filter((d) => isDue(habit, d))
  return due.length ? Math.round((due.filter((d) => done.has(d)).length / due.length) * 100) : null
}

/* ---- Goals ---- */

/** With `auto` every sub-goal, milestone and task weighs the same. */
export function goalProgress(goal: Goal, records: Pick<Records, 'goals' | 'goal_milestones'>, tasks: TaskItem[], seen = new Set<string>()): number {
  if (goal.status === 'done') return 100
  if (!goal.auto || seen.has(goal.id)) return goal.progress
  seen.add(goal.id)
  const parts = [
    ...records.goals.filter((g) => g.parentId === goal.id).map((g) => goalProgress(g, records, tasks, seen)),
    ...records.goal_milestones.filter((m) => m.goalId === goal.id).map((m) => (m.completed ? 100 : 0)),
    ...tasks.filter((t) => goal.taskIds.includes(t.id)).map((t) => (t.completed ? 100 : 0)),
  ]
  return parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) : 0
}

export const isLate = (goal: Goal, today: string) => goal.status !== 'done' && goal.dueDate !== null && goal.dueDate < today

/* ---- Sport ---- */

export interface Targets {
  calories?: number | null
  protein?: number | null
  carbs?: number | null
  fat?: number | null
  water?: number | null
  steps?: number | null
  /** Minutes */
  sleep?: number | null
  workout?: number | null
  weight?: number | null
}

export const mealTotals = (meals: Meal[]) => ({
  calories: sum(meals, (m) => m.calories),
  protein: round(sum(meals, (m) => m.protein)),
  carbs: round(sum(meals, (m) => m.carbs)),
  fat: round(sum(meals, (m) => m.fat)),
})

/** Meals that were entered at least twice, the most frequent first */
export function frequentMeals(meals: Meal[], limit = 8): Meal[] {
  const found = new Map<string, { meal: Meal; count: number }>()
  for (const meal of [...meals].sort((a, b) => a.date.localeCompare(b.date))) {
    const key = meal.name.trim().toLocaleLowerCase()
    // The last one has the numbers the user trusts now
    found.set(key, { meal, count: (found.get(key)?.count ?? 0) + 1 })
  }
  return [...found.values()].filter((x) => x.count > 1).sort((a, b) => b.count - a.count).slice(0, limit).map((x) => x.meal)
}

/* ---- Academic ---- */

export function takesPlace(slot: CourseSlot, day: string): boolean {
  if (slot.weekday !== weekdayOf(day) || day < slot.startDate || (slot.endDate && day > slot.endDate)) return false
  return slot.recurrence === 'weekly' || (daysBetween(monday(slot.startDate), monday(day)) / 7) % 2 === 0
}

export function topicProgress(topics: CourseTopic[]): number | null {
  return topics.length ? Math.round((topics.filter((t) => t.completed).length / topics.length) * 100) : null
}

/* ---- Reading ---- */

export const bookProgress = (book: Book) =>
  book.status === 'finished' ? 100 : book.pagesTotal ? Math.min(100, Math.round((book.pagesCurrent / book.pagesTotal) * 100)) : null

/** Days in a row with reading, up to today or yesterday */
export function readingStreak(entries: ReadingEntry[], today: string): number {
  const days = new Set(entries.filter((e) => e.pagesRead > 0 || e.duration).map((e) => e.date))
  let day = days.has(today) ? today : addDays(today, -1)
  let run = 0
  for (; days.has(day); day = addDays(day, -1)) run++
  return run
}

/* ---- Calendar ---- */

/** Workouts, exams and lessons. They are shown from the plan itself, so there is no copy that could go stale. */
export function planDates(records: Records, today: string, timezone: string): CalendarEventItem[] {
  const plans = new Map(records.plans.map((p) => [p.id, p]))
  const courses = new Map(records.courses.map((c) => [c.id, c]))
  const item = (plan: PlanRecord, key: string, date: string, title: string, category: CalendarEventItem['category'], from?: string | null, to?: string | null): CalendarEventItem => ({
    id: `${key}@${date}`,
    eventId: key,
    planId: plan.id,
    title,
    date,
    startTime: from ?? '00:00',
    endTime: from ? (to ?? later(from)) : '24:00',
    allDay: !from,
    timezone,
    category,
    spaceId: plan.spaceId,
    notes: plan.title,
  })
  const found: CalendarEventItem[] = []
  for (const w of records.workouts) {
    const plan = plans.get(w.planId)
    // One with a task is in the calendar as that task
    if (plan && !w.taskId && w.status !== 'rest') found.push(item(plan, w.id, w.date, (w.status === 'done' ? '✓ ' : '') + w.title, 'personal'))
  }
  for (const e of records.exams) {
    const course = courses.get(e.courseId)
    const plan = course && plans.get(course.planId)
    if (plan) found.push(item(plan, e.id, e.date, `Exam: ${e.title}`, 'deadline', e.time))
  }
  const [first, last] = [monday(addMonths(today, -2)), addMonths(today, 6)]
  for (const slot of records.course_schedule) {
    const course = courses.get(slot.courseId)
    const plan = course && plans.get(course.planId)
    if (!plan) continue
    const end = slot.endDate && slot.endDate < last ? slot.endDate : last
    for (let day = addDays(first, slot.weekday - 1); day <= end; day = addDays(day, 7)) {
      if (takesPlace(slot, day)) found.push(item(plan, slot.id, day, slot.kind === 'study' ? `Study: ${course.name}` : course.name, 'deep-work', slot.startTime, slot.endTime))
    }
  }
  return found
}

/** An hour later, but not past midnight */
function later(time: string): string {
  const [h, m] = time.split(':')
  return Number(h) >= 23 ? '24:00' : `${String(Number(h) + 1).padStart(2, '0')}:${m}`
}
