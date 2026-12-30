import { PlanningArtwork } from '../../components/Artwork/PlanningArtwork'
import type { PlanningTemplateMeta } from './types'

export function TemplateCard({ template, onCreate }: { template: PlanningTemplateMeta; onCreate: () => void }) {
  return (
    <button className="rn-plan-card" data-template={template.id} onClick={onCreate}>
      <PlanningArtwork kind={template.id} />
      <span className="rn-plan-row">
        <span className="rn-eyebrow">{template.code}</span>
        <strong>{template.name}</strong>
        <span>Create →</span>
      </span>
      <span>{template.description}</span>
    </button>
  )
}
