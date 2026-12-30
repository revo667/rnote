import { useMemo, useState } from 'react'
import { useVault } from '../../../stores/vault'
import { PlanShell, type PlanViewProps } from '../shared'
import { SportNutrition } from './SportNutrition'
import { SportOverview } from './SportOverview'
import { SportProgress } from './SportProgress'
import { SportTraining, isDone } from './SportTraining'

const TABS = { overview: 'Overview', training: 'Training', nutrition: 'Nutrition', progress: 'Progress' }

/** The records of one plan */
function useSport(planId: string) {
  const { sport_daily, workouts, exercise_sets, meals } = useVault((s) => s.records)
  return useMemo(() => {
    const own = workouts.filter((w) => w.planId === planId).sort((a, b) => a.date.localeCompare(b.date))
    const ids = new Set(own.map((w) => w.id))
    return {
      days: sport_daily.filter((d) => d.planId === planId).sort((a, b) => a.date.localeCompare(b.date)),
      workouts: own,
      sets: exercise_sets.filter((s) => ids.has(s.workoutId)).sort((a, b) => a.position - b.position),
      meals: meals.filter((m) => m.planId === planId),
    }
  }, [sport_daily, workouts, exercise_sets, meals, planId])
}

export type SportData = ReturnType<typeof useSport>
export type SportProps = PlanViewProps & { data: SportData; day: string; setDay: (day: string) => void }

export function SportView(props: PlanViewProps) {
  const [tab, setTab] = useState<keyof typeof TABS>('overview')
  const [day, setDay] = useState(props.today)
  const data = useSport(props.plan.id)
  const done = data.workouts.filter((w) => isDone(w, props.tasks)).length
  const page = { ...props, data, day, setDay }
  return (
    <PlanShell plan={props.plan} facts={`${done} ${done === 1 ? 'workout' : 'workouts'} done`} tabs={TABS} tab={tab} onTab={setTab} onBack={props.onBack} onAskAI={props.onAskAI}>
      {tab === 'overview' && <SportOverview {...page} />}
      {tab === 'training' && <SportTraining {...page} />}
      {tab === 'nutrition' && <SportNutrition {...page} />}
      {tab === 'progress' && <SportProgress {...page} />}
    </PlanShell>
  )
}
