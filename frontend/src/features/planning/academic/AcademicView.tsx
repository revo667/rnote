import { useMemo, useState } from 'react'
import { useVault } from '../../../stores/vault'
import { PlanShell, type PlanViewProps } from '../shared'
import { AcademicCourses } from './AcademicCourses'
import { AcademicExams } from './AcademicExams'
import { AcademicOverview } from './AcademicOverview'
import { AcademicSchedule } from './AcademicSchedule'
import { AcademicStudy } from './AcademicStudy'

const TABS = { overview: 'Overview', courses: 'Courses', schedule: 'Schedule', exams: 'Exams', study: 'Study' }
export type AcademicTab = keyof typeof TABS

/** The records of one plan */
function useAcademic(planId: string) {
  const r = useVault((s) => s.records)
  return useMemo(() => {
    const courses = r.courses.filter((c) => c.planId === planId)
    const ids = new Set(courses.map((c) => c.id))
    const own = <T extends { courseId: string }>(rows: T[]) => rows.filter((x) => ids.has(x.courseId))
    return {
      courses,
      topics: own(r.course_topics).sort((a, b) => a.position - b.position),
      slots: own(r.course_schedule).sort((a, b) => a.startTime.localeCompare(b.startTime)),
      exams: own(r.exams).sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '')),
      sessions: own(r.study_sessions).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    }
  }, [r.courses, r.course_topics, r.course_schedule, r.exams, r.study_sessions, planId])
}

export type AcademicProps = PlanViewProps & { data: ReturnType<typeof useAcademic>; go: (tab: AcademicTab, courseId?: string) => void; courseId: string | null; setCourse: (id: string | null) => void }

export function AcademicView(props: PlanViewProps) {
  const [tab, setTab] = useState<AcademicTab>('overview')
  const [courseId, setCourse] = useState<string | null>(null)
  const data = useAcademic(props.plan.id)
  const go = (next: AcademicTab, id?: string) => {
    setTab(next)
    if (id) setCourse(id)
  }
  const page = { ...props, data, go, courseId, setCourse }
  return (
    <PlanShell plan={props.plan} facts={`${data.courses.length} ${data.courses.length === 1 ? 'course' : 'courses'}`} tabs={TABS} tab={tab} onTab={setTab} onBack={props.onBack} onAskAI={props.onAskAI}>
      {tab === 'overview' && <AcademicOverview {...page} />}
      {tab === 'courses' && <AcademicCourses {...page} />}
      {tab === 'schedule' && <AcademicSchedule {...page} />}
      {tab === 'exams' && <AcademicExams {...page} />}
      {tab === 'study' && <AcademicStudy {...page} />}
    </PlanShell>
  )
}
