import { lazy, Suspense, useMemo, useState } from 'react'
import { client } from '../../api/client'
import { RoadmapEngraving } from '../../components/Artwork/RoadmapEngraving'
import { Dialog } from '../../components/primitives/Dialog'
import { toAttachment } from '../../domain/views'
import * as vault from '../../stores/vault'
import { AcademicView } from './academic/AcademicView'
import { GoalsView } from './goals/GoalsView'
import { HabitView } from './habits/HabitView'
import { NewPlan } from './NewPlan'
import { PlanningHeader } from './PlanningHeader'
import { PlanningLibrary } from './PlanningLibrary'
import { ReadingView } from './reading/ReadingView'
import type { PlanTemplate } from './records'
import { RoadmapSetup } from './roadmap/RoadmapSetup'
import { RoadmapView } from './roadmap/RoadmapView'
import type { PlanViewProps } from './shared'
import { SportView } from './sport/SportView'
import { planFacts, planItems, type PlanItem } from './summary'
import { TemplateGallery } from './TemplateGallery'
import type { PlanningGalleryTab, PlanningTemplateId, RoadmapDocument, RoadmapStage, RoadmapViewProps } from './types'
import './planning.css'
import './roadmap/roadmap.css'
import './plans.css'

// Only the board needs the flow library
const MindnotesView = lazy(() => import('./mindnotes/MindnotesView').then((m) => ({ default: m.MindnotesView })))

const VIEWS: Record<PlanTemplate, React.ComponentType<PlanViewProps>> = {
  mindnotes: MindnotesView,
  sport: SportView,
  academic: AcademicView,
  habit: HabitView,
  goals: GoalsView,
  reading: ReadingView,
}

/** The plans of a space, and which one is open. Lives above the view, so opening a linked note keeps the place. */
export function usePlanning(spaceId: string) {
  const roadmaps = vault.useVault((s) => s.roadmaps)
  const records = vault.useVault((s) => s.records.plans)
  const templates = vault.useVault((s) => s.roadmapTemplates)
  const [selected, select] = useState<string | null>(null)
  /** The template of the plan being made, `any` while none is chosen */
  const [creating, create] = useState<PlanningTemplateId | 'any' | null>(null)
  const plans = useMemo(() => planItems(records, roadmaps).filter((p) => p.spaceId === spaceId), [records, roadmaps, spaceId])
  const customTemplates = useMemo(() => templates.filter((t) => t.spaceId === spaceId).map((t) => t.template), [templates, spaceId])
  return {
    spaceId,
    plans,
    creating,
    create,
    select,
    active: plans.find((p) => p.id === selected),
    customTemplates,
  }
}

/** Changes a stage as it is now. The user may have edited it while a task or a file was being saved. */
function changeStage(planId: string, stageId: string, change: (stage: RoadmapStage) => Partial<RoadmapStage>) {
  const plan = vault.useVault.getState().roadmaps.find((p) => p.id === planId)
  if (!plan?.stages.some((s) => s.id === stageId)) return false
  vault.editRoadmap({
    ...plan,
    updatedAt: new Date().toISOString(),
    stages: plan.stages.map((s) => (s.id === stageId ? { ...s, ...change(s) } : s)),
  })
  return true
}

export function toggleFavorite({ id, template, favorite }: PlanItem) {
  const roadmap = template === 'roadmap' && vault.useVault.getState().roadmaps.find((r) => r.id === id)
  if (roadmap) vault.editRoadmap({ ...roadmap, favorite: !favorite })
  else vault.patchRecord('plans', id, { favorite: !favorite })
}

type Props = Omit<PlanViewProps, 'plan' | 'onBack'> &
  Pick<RoadmapViewProps, 'onOpenCalendarDate' | 'onGenerateWithAI'> & {
    library: ReturnType<typeof usePlanning>
    onDelete: (plan: PlanItem) => void
  }

export function PlanningView({ library, onDelete, ...props }: Props) {
  const [tab, setTab] = useState<PlanningGalleryTab>('all')
  const { active, plans, select, creating, create, customTemplates, spaceId } = library
  const { today, tasks, notes, events } = props
  const roadmaps = vault.useVault((s) => s.roadmaps)
  const records = vault.useVault((s) => s.records)
  const roadmap = roadmaps.find((r) => r.id === active?.id)
  const plan = records.plans.find((p) => p.id === active?.id)
  const View = plan && VIEWS[plan.template]
  const deleteTemplate = (id: string) => void vault.deleteRoadmapTemplate(id)
  const attachFile = async (file: File) => {
    const id = await vault.storeFile(file)
    return id ? toAttachment({ id, name: file.name, size: file.size }) : null
  }
  const createTask = async (stageId: string, title: string) => {
    if (!roadmap) return false
    const id = await vault.createTask({ spaceId: roadmap.spaceId, title, noteId: null, priority: 'none', dueDate: null, dueTime: null, durationMinutes: null })
    return !!id && changeStage(roadmap.id, stageId, (s) => ({ taskIds: [...s.taskIds, id] }))
  }
  function apply(next: RoadmapDocument) {
    vault.editRoadmap(next)
    select(next.id)
    create(null)
  }
  const createPlan = (template: PlanTemplate, title: string) => {
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    vault.putRecord('plans', { id, spaceId, template, title, favorite: false, settings: {}, createdAt: now, updatedAt: now })
    select(id)
    create(null)
  }
  return (
    <>
      {roadmap ? (
        <RoadmapView
          key={roadmap.id}
          notes={notes}
          tasks={tasks}
          events={events}
          todayDate={today}
          onOpenNote={props.onOpenNote}
          onOpenTask={props.onOpenTask}
          onToggleTask={props.onToggleTask}
          onOpenCalendarDate={props.onOpenCalendarDate}
          onGenerateWithAI={props.onGenerateWithAI}
          roadmap={roadmap}
          onChange={apply}
          onCreateLinkedTask={createTask}
          onAttachFile={attachFile}
          onAddAttachment={(stageId, file) => changeStage(roadmap.id, stageId, (s) => ({ attachments: [...(s.attachments ?? []), file] }))}
          onOpenAttachment={(id) => void vault.openAttachment(id)}
          customTemplates={customTemplates}
          onSaveCustomTemplate={(template) => void vault.saveRoadmapTemplate(roadmap.spaceId, template)}
          onDeleteCustomTemplate={deleteTemplate}
          onBack={() => select(null)}
          coverArtwork={<RoadmapEngraving />}
        />
      ) : plan && View ? (
        <Suspense>
          <View key={plan.id} {...props} plan={plan} onBack={() => select(null)} />
        </Suspense>
      ) : (
        <div className="rn-page rn-planning">
          <PlanningHeader tab={tab} select={setTab} create={() => create('any')} />
          {!client.desktop && <p className="rn-plan-preview">Preview · Plans and saved templates last until you reload.</p>}
          {tab === 'favorites' || (tab === 'all' && plans.length > 0) ? (
            <PlanningLibrary plans={plans} facts={(p) => planFacts(p, records, roadmaps, tasks, today)} open={select} toggleFavorite={toggleFavorite} remove={onDelete} favorites={tab === 'favorites'} />
          ) : (
            <TemplateGallery onCreate={create} />
          )}
        </div>
      )}
      {creating && creating !== 'roadmap' && <NewPlan template={creating === 'any' ? null : creating} onClose={() => create(null)} onCreate={createPlan} onRoadmap={() => create('roadmap')} />}
      <Dialog
        open={creating === 'roadmap'}
        onClose={() => create(null)}
        title="New roadmap"
        subtitle="Choose a starting point, then name your roadmap."
        maxWidth={850}
      >
        <RoadmapSetup
          todayDate={today}
          spaceId={spaceId}
          customTemplates={customTemplates}
          onDeleteCustomTemplate={deleteTemplate}
          onApplyRoadmap={apply}
          onCancel={() => create(null)}
        />
      </Dialog>
    </>
  )
}
