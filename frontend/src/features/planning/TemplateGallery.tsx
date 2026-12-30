import { PLANNING_TEMPLATE_CATALOG, type PlanningTemplateId } from './types'
import { TemplateCard } from './TemplateCard'

export function TemplateGallery({ onCreate }: { onCreate: (template: PlanningTemplateId) => void }) {
  return (
    <section className="rn-plan-gallery" aria-label="Plan templates">
      {PLANNING_TEMPLATE_CATALOG.map((template) => (
        <TemplateCard key={template.id} template={template} onCreate={() => onCreate(template.id)} />
      ))}
    </section>
  )
}
