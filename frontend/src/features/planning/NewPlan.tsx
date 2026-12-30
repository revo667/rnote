import { useState } from 'react'
import { Button } from '../../components/primitives/Button'
import { Dialog } from '../../components/primitives/Dialog'
import { PLANNING_TEMPLATE_CATALOG, type PlanningTemplateId } from './types'

/** Chooses a template and a name. A roadmap goes on to its own dialog, which has templates of its own. */
export function NewPlan({ template, onClose, onCreate, onRoadmap }: { template: PlanningTemplateId | null; onClose: () => void; onCreate: (template: Exclude<PlanningTemplateId, 'roadmap'>, title: string) => void; onRoadmap: () => void }) {
  const [chosen, choose] = useState<PlanningTemplateId>(template ?? 'mindnotes')
  const [title, setTitle] = useState('')
  const meta = PLANNING_TEMPLATE_CATALOG.find((t) => t.id === chosen)!
  return (
    <Dialog
      open
      onClose={onClose}
      title="New plan"
      subtitle="You can have several plans of each kind."
      maxWidth={640}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="rn-new-plan" variant="primary">
            {chosen === 'roadmap' ? 'Choose a starting point' : 'Create'}
          </Button>
        </>
      }
    >
      <form
        id="rn-new-plan"
        className="rn-form-grid"
        onSubmit={(e) => {
          e.preventDefault()
          if (chosen === 'roadmap') onRoadmap()
          else onCreate(chosen, title.trim() || meta.name)
        }}
      >
        <div className="rn-plan-choices" role="radiogroup" aria-label="Template">
          {PLANNING_TEMPLATE_CATALOG.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={chosen === t.id} className="rn-plan-choice" onClick={() => choose(t.id)}>
              {t.name}
              <span>{t.tagline}</span>
            </button>
          ))}
        </div>
        {chosen !== 'roadmap' && (
          <label className="rn-field">
            Name
            <input className="rn-input" data-dialog-focus="true" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={meta.name} />
          </label>
        )}
      </form>
    </Dialog>
  )
}
