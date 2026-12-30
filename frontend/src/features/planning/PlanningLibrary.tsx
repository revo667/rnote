import { PlanningArtwork } from '../../components/Artwork/PlanningArtwork'
import { useVisuals } from '../../components/layout/AppShell'
import type { PlanItem } from './summary'

/** The plans as cards, in the place the templates have while there are none */
export function PlanningLibrary({
  plans,
  facts,
  open,
  toggleFavorite,
  remove,
  favorites,
}: {
  plans: PlanItem[]
  facts: (plan: PlanItem) => [string, string]
  open: (id: string) => void
  toggleFavorite: (plan: PlanItem) => void
  remove: (plan: PlanItem) => void
  favorites: boolean
}) {
  const { Icon } = useVisuals()
  const visible = plans.filter((plan) => !favorites || plan.favorite)
  if (!visible.length) return <p className="rn-plan-none">Star a plan to keep it here.</p>
  return (
    <section className="rn-plan-gallery" aria-label={favorites ? 'Favorite plans' : 'Your plans'}>
      {visible.map((plan) => (
        <div key={plan.id} className="rn-plan-item">
          <button className="rn-plan-card" onClick={() => open(plan.id)}>
            <PlanningArtwork kind={plan.template} />
            <span className="rn-plan-row">
              <strong>{plan.title}</strong>
            </span>
            <span>{[plan.title !== plan.kind && plan.kind, ...facts(plan)].filter(Boolean).join(' · ')}</span>
          </button>
          <div className="rn-plan-item__actions">
            <button aria-pressed={plan.favorite} aria-label={'Favorite ' + plan.title} title={plan.favorite ? 'Remove from favorites' : 'Add to favorites'} onClick={() => toggleFavorite(plan)}>
              {plan.favorite ? '★' : '☆'}
            </button>
            <button aria-label={'Delete ' + plan.title} title="Delete plan" onClick={() => remove(plan)}>
              <Icon name="trash" size={13} />
            </button>
          </div>
        </div>
      ))}
    </section>
  )
}
