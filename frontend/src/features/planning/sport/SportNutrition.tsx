import { useMemo, useState } from 'react'
import { Button } from '../../../components/primitives/Button'
import { addDays } from '../../../domain/dates'
import * as vault from '../../../stores/vault'
import { frequentMeals, mealTotals } from '../logic'
import type { Meal, MealType } from '../records'
import { AddLine, IconAction, NumberField, Section, Stat } from '../shared'
import { DayBar, targetsOf } from './SportOverview'
import type { SportProps } from './SportView'

const TYPES: Record<MealType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' }
const NUMBERS = { calories: 'kcal', protein: 'Protein g', carbs: 'Carbs g', fat: 'Fat g' } as const

export function SportNutrition({ plan, today, data, day, setDay }: SportProps) {
  const [type, setType] = useState<MealType>('breakfast')
  const targets = targetsOf(plan)
  const meals = data.meals.filter((m) => m.date === day)
  const before = data.meals.filter((m) => m.date === addDays(day, -1))
  const often = useMemo(() => frequentMeals(data.meals), [data.meals])
  const totals = mealTotals(meals)
  const add = (mealType: MealType, from: Partial<Meal> & { name: string }) =>
    vault.putRecord('meals', { calories: null, protein: null, carbs: null, fat: null, ...from, id: crypto.randomUUID(), planId: plan.id, date: day, mealType })

  return (
    <>
      <DayBar day={day} setDay={setDay} today={today} />
      <div className="rn-plan-stats">
        <Stat label="Calories" value={totals.calories} unit="kcal" target={targets.calories} />
        <Stat label="Protein" value={totals.protein} unit="g" target={targets.protein} />
        <Stat label="Carbs" value={totals.carbs} unit="g" target={targets.carbs} />
        <Stat label="Fat" value={totals.fat} unit="g" target={targets.fat} />
      </div>
      {before.length > 0 && (
        <div>
          <Button size="sm" variant="outline" onClick={() => vault.putRecords('meals', before.map((m) => ({ ...m, id: crypto.randomUUID(), date: day })))}>
            Copy {before.length} from the day before
          </Button>
        </div>
      )}
      {often.length > 0 && (
        <Section
          title="Frequent meals"
          action={
            <select className="rn-select" aria-label="Add to" value={type} onChange={(e) => setType(e.target.value as MealType)}>
              {Object.entries(TYPES).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          }
        >
          <div className="rn-plan-bar">
            {often.map((m) => (
              <button key={m.id} type="button" className="rn-pill-toggle" onClick={() => add(type, m)}>
                + {m.name}
                {m.calories !== null && ` · ${m.calories} kcal`}
              </button>
            ))}
          </div>
        </Section>
      )}
      {(Object.keys(TYPES) as MealType[]).map((t) => {
        const own = meals.filter((m) => m.mealType === t)
        return (
          <Section key={t} title={TYPES[t]} action={own.length > 0 && <span className="rn-mono-note">{mealTotals(own).calories} kcal</span>}>
            {own.map((m) => (
              <div key={m.id} className="rn-plan-fields">
                <label className="rn-field">
                  Food
                  <input className="rn-input rn-input--sm" value={m.name} onChange={(e) => vault.patchRecord('meals', m.id, { name: e.target.value })} />
                </label>
                {(Object.keys(NUMBERS) as (keyof typeof NUMBERS)[]).map((key) => (
                  <label key={key} className="rn-field">
                    {NUMBERS[key]}
                    <NumberField whole={key === 'calories'} value={m[key]} onCommit={(n) => vault.patchRecord('meals', m.id, { [key]: n })} />
                  </label>
                ))}
                <div className="rn-field">
                  &nbsp;
                  <IconAction icon="trash" label={`Delete ${m.name}`} onClick={() => void vault.deleteRecords([{ table: 'meals', id: m.id }])} />
                </div>
              </div>
            ))}
            <AddLine placeholder={`Add to ${TYPES[t].toLowerCase()}`} onAdd={(name) => add(t, { name })} />
          </Section>
        )
      })}
    </>
  )
}
