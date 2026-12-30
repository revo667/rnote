import { Button } from '../../components/primitives/Button'
import type { PlanningGalleryTab } from './types'

const tabs = { all: 'All plans', templates: 'Templates', favorites: 'Favorites' } as const
export function PlanningHeader({
  tab,
  select,
  create,
}: {
  tab: PlanningGalleryTab
  select: (tab: PlanningGalleryTab) => void
  create: () => void
}) {
  return (
    <>
      <header className="rn-plan-row">
        <h1 className="rn-display-title">Planning</h1>
        <Button variant="primary" onClick={create}>
          + New plan
        </Button>
      </header>
      <nav className="rn-plan-tabs" aria-label="Planning">
        {(Object.keys(tabs) as PlanningGalleryTab[]).map((id) => (
          <button key={id} aria-pressed={tab === id} onClick={() => select(id)}>
            {tabs[id]}
          </button>
        ))}
      </nav>
    </>
  )
}
