import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { TaskItem } from '../../design/types.ts'
import type { Goal, Habit, Meal, MindCard, PlanRecord, Records } from './records.ts'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !specifier.endsWith('.ts') && context.parentURL) {
      const candidate = new URL(specifier + '.ts', context.parentURL)
      if (existsSync(fileURLToPath(candidate))) return { url: pathToFileURL(fileURLToPath(candidate)).href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const templates = await import('./roadmap/templates.ts')
const logic = await import('./logic.ts')
const summary = await import('./summary.ts')
const board = await import('./mindnotes/board.ts')

const emptyRecords = (): Records => ({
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

test('all 7 built-in Roadmap templates instantiate cleanly and round-trip via custom templates', () => {
  assert.equal(templates.ROADMAP_TEMPLATES.length, 7)
  const expectedIds = ['blank', 'product', 'learning', 'career', 'startup', 'personal', 'yearly']
  assert.deepEqual(
    templates.ROADMAP_TEMPLATES.map((t) => t.id),
    expectedIds,
  )

  for (const tpl of templates.ROADMAP_TEMPLATES) {
    const doc = templates.instantiateRoadmapTemplate(tpl, { spaceId: 'space-work', anchorDate: '2027-01-10' })
    assert.ok(doc.statuses.length >= 4, tpl.id)
    assert.ok(doc.stages.length >= 1, tpl.id)
    const stageIds = new Set(doc.stages.map((s) => s.id))
    const statusIds = new Set(doc.statuses.map((s) => s.id))
    for (const st of doc.stages) {
      assert.ok(statusIds.has(st.statusId))
      if (st.parentId) assert.ok(stageIds.has(st.parentId))
      for (const dep of st.dependencyIds) assert.ok(stageIds.has(dep))
    }
  }

  // Round-trip save-as-template preserves structure with fresh IDs
  const product = templates.instantiateRoadmapTemplate(templates.ROADMAP_TEMPLATES[1]!, {
    title: 'rnote v1',
    anchorDate: '2027-01-10',
  })
  const saved = templates.createTemplateFromRoadmap(product, { name: 'Team Delivery' })
  assert.equal(saved.category, 'custom')
  assert.equal(saved.stages.length, product.stages.length)
  assert.equal(saved.milestones.length, product.milestones.length)

  const copy = templates.instantiateRoadmapTemplate(saved, { anchorDate: '2027-03-01' })
  assert.notEqual(copy.id, product.id)
  assert.equal(copy.stages.length, product.stages.length)
  assert.equal(templates.listRoadmapDependencies(copy).length, templates.listRoadmapDependencies(product).length)
})

test('wouldCreateDependencyCycle prevents direct, self, and transitive cycles', () => {
  const rm = templates.instantiateRoadmapTemplate(templates.ROADMAP_TEMPLATES[0]!, { anchorDate: '2027-01-01' })
  const stId = rm.statuses[0]!.id
  const stage = (id: string, dependencyIds: string[] = []) => ({
    id,
    roadmapId: rm.id,
    parentId: null,
    title: id,
    description: '',
    statusId: stId,
    priority: 'medium' as const,
    startDate: null,
    endDate: null,
    completedAt: null,
    progress: 0,
    order: 1,
    taskIds: [],
    noteIds: [],
    dependencyIds,
    tags: [],
  })
  const stages = [stage('A'), stage('B', ['A']), stage('C', ['B'])]
  assert.equal(templates.wouldCreateDependencyCycle(stages, 'A', 'A'), true)
  assert.equal(templates.wouldCreateDependencyCycle(stages, 'A', 'B'), true)
  assert.equal(templates.wouldCreateDependencyCycle(stages, 'A', 'C'), true)
  assert.equal(templates.wouldCreateDependencyCycle(stages, 'C', 'A'), false)
})

test('Roadmap progress rolls up from linked tasks, sub-stages, done status, and tracks overdue stages', () => {
  const rm = templates.instantiateRoadmapTemplate(templates.ROADMAP_TEMPLATES[1]!, { anchorDate: '2027-01-10' })
  const activeStatus = rm.statuses.find((s) => s.kind === 'active')!
  const doneStatus = rm.statuses.find((s) => s.kind === 'done')!

  const task = (id: string, completed: boolean): TaskItem => ({
    id,
    title: id,
    completed,
    bucket: completed ? 'completed' : 'today',
    priority: 'medium',
    dueDate: null,
    dueLabel: null,
    overdue: false,
    spaceId: 'space-work',
    tags: [],
  })

  // Link 2 tasks (1 done, 1 open) to a leaf stage -> 50%
  const devPlanning = rm.stages.find((s) => s.title === 'Planning')!
  devPlanning.taskIds = ['t1', 't2']
  const tasks = [task('t1', true), task('t2', false)]
  assert.equal(templates.computeStageProgress(devPlanning, rm.stages, tasks, rm.statuses), 50)

  // Parent stage "Phase 03 — Development" averages its 3 children: Backend (done=100), Sync (45), Planning (50) => 65
  const dev = rm.stages.find((s) => s.title === 'Phase 03 — Development')!
  assert.equal(templates.computeStageProgress(dev, rm.stages, tasks, rm.statuses), 65)

  // Overdue check
  const lateStage = { ...devPlanning, statusId: activeStatus.id, endDate: '2027-01-05', completedAt: null }
  assert.equal(templates.isStageOverdue(lateStage, rm.statuses, '2027-01-10'), true)
  assert.equal(templates.isStageOverdue({ ...lateStage, statusId: doneStatus.id }, rm.statuses, '2027-01-10'), false)

  // Overall roadmap progress is between 0 and 100
  const overall = templates.computeRoadmapProgress(rm, tasks)
  assert.ok(overall > 0 && overall < 100)
})

test('Planning logic handles habits, goals, sport, academic, reading, mindnotes and calendar dates', () => {
  // Habits
  const habit: Habit = { id: 'h1', planId: 'p1', title: 'Run', color: null, schedule: [1, 3, 5], position: 1, startDate: '2027-01-04', archivedAt: null }
  const done = new Set(['2027-01-04', '2027-01-06']) // Mon & Wed done, Fri (2027-01-08) is today and not yet done
  assert.deepEqual(logic.streaks(habit, done, '2027-01-08'), { current: 2, longest: 2 })
  assert.equal(logic.habitRate(habit, done, '2027-01-04', '2027-01-08'), 67)

  // Goals auto progress
  const gParent: Goal = {
    id: 'g1', planId: 'pg', parentId: null, title: 'Root', description: '', startDate: null, dueDate: '2027-01-01',
    priority: 'high', status: 'active', progress: 0, auto: true, noteIds: [], taskIds: ['tk1'], position: 1, completedAt: null,
  }
  const gChild: Goal = { ...gParent, id: 'g2', parentId: 'g1', status: 'done', progress: 100, taskIds: [] }
  const rec = emptyRecords()
  rec.goals = [gParent, gChild]
  rec.goal_milestones = [{ id: 'gm1', goalId: 'g1', title: 'M1', dueDate: null, completed: false, position: 1 }]
  const tk1: TaskItem = { id: 'tk1', title: 'T', completed: true, bucket: 'completed', priority: 'none', dueDate: null, dueLabel: null, overdue: false, spaceId: 'space-work', tags: [] }
  // Child=100, milestone=0, task=100 => average 67
  assert.equal(logic.goalProgress(gParent, rec, [tk1]), 67)
  assert.equal(logic.isLate(gParent, '2027-01-10'), true)

  // Sport meals
  const meals: Meal[] = [
    { id: 'm1', planId: 'ps', date: '2027-01-01', mealType: 'breakfast', name: 'Oats', calories: 400, protein: 20, carbs: 55, fat: 10 },
    { id: 'm2', planId: 'ps', date: '2027-01-02', mealType: 'breakfast', name: 'oats', calories: 420, protein: 22, carbs: 55, fat: 10 },
  ]
  assert.equal(logic.mealTotals(meals).calories, 820)
  assert.equal(logic.frequentMeals(meals)[0]?.calories, 420)

  // Academic schedule + Reading streak
  assert.equal(logic.takesPlace({ id: 'cs1', courseId: 'c1', kind: 'class', weekday: 1, startTime: '09:00', endTime: '10:30', recurrence: 'biweekly', startDate: '2027-01-04', endDate: null }, '2027-01-11'), false)
  assert.equal(logic.takesPlace({ id: 'cs1', courseId: 'c1', kind: 'class', weekday: 1, startTime: '09:00', endTime: '10:30', recurrence: 'biweekly', startDate: '2027-01-04', endDate: null }, '2027-01-18'), true)
  assert.equal(logic.readingStreak([{ id: 'r1', bookId: 'b1', date: '2027-01-09', pagesRead: 15, duration: 20 }, { id: 'r2', bookId: 'b1', date: '2027-01-08', pagesRead: 10, duration: 15 }], '2027-01-10'), 2)

  // Calendar projection from plans (workouts + exams + course lessons)
  const ts = '2027-01-01T00:00:00.000Z'
  const sportPlan: PlanRecord = { id: 'ps', spaceId: 'space-work', template: 'sport', title: 'Sport', favorite: false, settings: {}, createdAt: ts, updatedAt: ts }
  const acadPlan: PlanRecord = { id: 'pa', spaceId: 'space-work', template: 'academic', title: 'Uni', favorite: false, settings: {}, createdAt: ts, updatedAt: ts }
  rec.plans = [sportPlan, acadPlan]
  rec.workouts = [{ id: 'w1', planId: 'ps', date: '2027-01-10', title: 'Legs', duration: 45, status: 'planned', taskId: null }]
  rec.courses = [{ id: 'c1', planId: 'pa', name: 'Math', term: 'Spring', grade: '', color: null, icon: null, noteIds: [], taskIds: [] }]
  rec.exams = [{ id: 'ex1', courseId: 'c1', title: 'Final', date: '2027-01-20', time: '10:00', topics: '', result: '', reminder: 3 }]
  const calItems = logic.planDates(rec, '2027-01-10', 'Europe/Istanbul')
  assert.ok(calItems.some((e) => e.title === 'Legs' && e.planId === 'ps'))
  assert.ok(calItems.some((e) => e.title === 'Exam: Final' && e.startTime === '10:00' && e.endTime === '11:00'))

  // Mindnotes helpers preserve external links across undo diff
  assert.deepEqual(board.splitCard('# Roadmap Idea\nSecond line'), { title: 'Roadmap Idea', body: 'Second line' })
  const cNow: MindCard = { id: 'c1', planId: 'pm', content: 'Updated', x: 20, y: 20, width: 200, height: 100, color: null, tags: [], noteId: 'n1', taskId: null, eventId: null, createdAt: ts, updatedAt: ts }
  const cOld: MindCard = { ...cNow, content: 'Before', noteId: null }
  const diff = board.difference({ cards: [cNow], edges: [] }, { cards: [cOld], edges: [] })
  assert.equal(diff.cards[0]?.content, 'Before')
  assert.equal(diff.cards[0]?.noteId, 'n1')

  // planItems & planFacts cover roadmaps and plans together
  const rm = templates.SAMPLE_RNOTE_ROADMAP
  const allPlans = summary.planItems(rec.plans, [rm])
  assert.equal(allPlans.length, 3)
  const rmItem = allPlans.find((p) => p.template === 'roadmap')!
  const [stageCount, pct] = summary.planFacts(rmItem, rec, [rm], [], '2027-01-10')
  assert.match(stageCount, /stages/)
  assert.match(pct, /%$/)
})
