import { useEffect } from 'react'
import { todayIn } from '../../../domain/dates'
import * as vault from '../../../stores/vault'

/** Kept in the settings, so a restart of the app does not lose it */
export interface StudyTimer {
  courseId: string
  /** Milliseconds since 1970 */
  startedAt: number
  /** Minutes of focus or of the break */
  minutes: number
  rest: boolean
}

const current = () => vault.useVault.getState().settings.studyTimer as StudyTimer | null | undefined

export function startTimer(timer: Omit<StudyTimer, 'startedAt'>) {
  vault.saveSetting('studyTimer', { ...timer, startedAt: Date.now() } satisfies StudyTimer)
}

/** Ends what is running. Focus of a minute or more is written down. */
export function stopTimer() {
  const timer = current()
  if (!timer) return
  vault.saveSetting('studyTimer', null)
  const passed = Math.min(timer.minutes, Math.floor((Date.now() - timer.startedAt) / 60_000))
  const { records, preferences } = vault.useVault.getState()
  const course = records.courses.find((c) => c.id === timer.courseId)
  if (timer.rest) return vault.notify('The break is over')
  if (!course || passed < 1) return
  const started = new Date(timer.startedAt)
  vault.putRecord('study_sessions', {
    id: crypto.randomUUID(),
    courseId: course.id,
    date: todayIn(preferences.timezone, started),
    startedAt: started.toISOString(),
    duration: passed,
    status: passed >= timer.minutes ? 'done' : 'stopped',
  })
  vault.notify(`${passed} min of ${course.name} written down`)
}

/** Runs above the screens, so a session also ends while another one is open */
export function useStudyTimer() {
  const timer = vault.useVault((s) => s.settings.studyTimer as StudyTimer | null | undefined)
  useEffect(() => {
    if (!timer) return
    const end = setTimeout(stopTimer, Math.max(0, timer.startedAt + timer.minutes * 60_000 - Date.now()))
    return () => clearTimeout(end)
  }, [timer])
  return timer ?? null
}
