import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Button } from '../../../components/primitives/Button'
import {
  ROADMAP_TEMPLATES,
  createTemplateFromRoadmap,
  instantiateRoadmapTemplate,
} from './templates'
import type { RoadmapDocument, RoadmapTemplate } from './types'

export interface RoadmapSetupProps {
  todayDate: string
  spaceId?: string
  currentRoadmap?: RoadmapDocument
  customTemplates?: RoadmapTemplate[]
  initialTab?: 'choose' | 'save'
  onApplyRoadmap: (nextRoadmap: RoadmapDocument) => void
  onSaveCustomTemplate?: (template: RoadmapTemplate) => void
  onDeleteCustomTemplate?: (templateId: string) => void
  onCancel?: () => void
}

export function RoadmapSetup({
  todayDate,
  spaceId = 'space-work',
  currentRoadmap,
  customTemplates = [],
  initialTab = 'choose',
  onApplyRoadmap,
  onSaveCustomTemplate,
  onDeleteCustomTemplate,
  onCancel,
}: RoadmapSetupProps) {
  const [tab, setTab] = useState<'choose' | 'save'>(initialTab)
  const [filterCategory, setFilterCategory] = useState<'all' | 'system' | 'custom'>('all')
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    ROADMAP_TEMPLATES[1]?.id ?? ROADMAP_TEMPLATES[0]!.id,
  )
  const [titleDraft, setTitleDraft] = useState('')
  const [anchorDate, setAnchorDate] = useState(todayDate)

  // Save-as-template fields
  const [saveName, setSaveName] = useState(
    currentRoadmap ? `${currentRoadmap.title} Blueprint` : '',
  )
  const [saveSummary, setSaveSummary] = useState(
    currentRoadmap?.description ?? '',
  )
  const [savedToast, setSavedToast] = useState(false)
  const selectedRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!savedToast) return
    selectedRef.current?.focus()
    const timer = window.setTimeout(() => setSavedToast(false), 1800)
    return () => window.clearTimeout(timer)
  }, [savedToast])

  const allTemplates = useMemo(
    () => [...ROADMAP_TEMPLATES, ...customTemplates],
    [customTemplates],
  )

  const visibleTemplates = useMemo(
    () =>
      allTemplates.filter(
        (t) => filterCategory === 'all' || t.category === filterCategory,
      ),
    [allTemplates, filterCategory],
  )

  const selectedTemplate =
    visibleTemplates.find((t) => t.id === selectedTemplateId) ??
    visibleTemplates[0] ??
    ROADMAP_TEMPLATES[0]!

  const handleApplySubmit = (event: FormEvent) => {
    event.preventDefault()
    const created = instantiateRoadmapTemplate(selectedTemplate, {
      // A roadmap with content stays as it is, the template makes a new one beside it
      id: currentRoadmap && !currentRoadmap.stages.length && !currentRoadmap.milestones.length ? currentRoadmap.id : undefined,
      spaceId: currentRoadmap?.spaceId ?? spaceId,
      title: titleDraft.trim() || selectedTemplate.name,
      anchorDate,
    })
    onApplyRoadmap(created)
  }

  const handleSaveTemplateSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!currentRoadmap || !saveName.trim()) return
    const tpl = createTemplateFromRoadmap(currentRoadmap, {
      name: saveName,
      summary: saveSummary,
    })
    onSaveCustomTemplate?.(tpl)
    setSavedToast(true)
    setFilterCategory('custom')
    setSelectedTemplateId(tpl.id)
    setTab('choose')
  }

  return (
    <div className="rn-rm-setup">
      {/* Mode Switcher when an active roadmap exists */}
      {currentRoadmap && (
        <div className="rn-rm-setup__tabs">
          <div className="rn-segmented" role="tablist" aria-label="Template action">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'choose'}
              className={`rn-segmented__btn ${tab === 'choose' ? 'is-active' : ''}`.trim()}
              onClick={() => setTab('choose')}
            >
              Start from template ({allTemplates.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'save'}
              className={`rn-segmented__btn ${tab === 'save' ? 'is-active' : ''}`.trim()}
              onClick={() => setTab('save')}
            >
              Save current as template
            </button>
          </div>
        </div>
      )}

      {tab === 'save' && currentRoadmap ? (
        <form className="rn-rm-setup__save-form" onSubmit={handleSaveTemplateSubmit}>
          <span className="rn-eyebrow">// REUSABLE USER TEMPLATE</span>
          <h3 className="rn-section__title">
            Save “{currentRoadmap.title}” as a reusable Roadmap blueprint
          </h3>
          <p className="rn-rm-setup__desc">
            Preserves your {currentRoadmap.statuses.length} status columns,{' '}
            {currentRoadmap.stages.length} stages, relative durations,
            dependencies, and {currentRoadmap.milestones.length} milestones.
          </p>

          <label className="rn-field">
            <span>Template name</span>
            <input
              type="text"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="e.g. Quarterly Engineering Cycle"
              className="rn-input"
              required
            />
          </label>

          <label className="rn-field">
            <span>Description</span>
            <textarea
              rows={3}
              value={saveSummary}
              onChange={(e) => setSaveSummary(e.target.value)}
              placeholder="When to use this roadmap structure…"
              className="rn-rm-details__textarea"
            />
          </label>

          <div className="rn-rm-setup__foot">
            {onCancel && (
              <Button type="button" variant="ghost" onClick={onCancel}>
                Close
              </Button>
            )}
            <Button
              type="submit"
              variant="primary"
              disabled={!saveName.trim()}
            >
              Save template
            </Button>
          </div>
        </form>
      ) : (
        <form className="rn-rm-setup__grid" onSubmit={handleApplySubmit}>
          {/* Left: 7 Built-In + Custom Templates List */}
          <div className="rn-rm-setup__list-col">
            {savedToast && <span role="status" className="rn-badge rn-badge--ok">Template saved</span>}
            <div className="rn-rm-setup__filter-row">
              <span className="rn-eyebrow">// TEMPLATES</span>
              {customTemplates.length > 0 && (
                <div className="rn-segmented">
                  {(['all', 'system', 'custom'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={`rn-segmented__btn ${
                        filterCategory === cat ? 'is-active' : ''
                      }`.trim()}
                      onClick={() => setFilterCategory(cat)}
                    >
                      {cat === 'all'
                        ? 'All'
                        : cat === 'system'
                          ? 'Built-in (7)'
                          : `Saved (${customTemplates.length})`}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div
              className="rn-rm-setup__options"
              role="radiogroup"
              aria-label="Roadmap templates"
            >
              {visibleTemplates.map((tpl) => {
                const selected = tpl.id === selectedTemplate.id
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    ref={selected ? selectedRef : undefined}
                    data-dialog-focus={selected || undefined}
                    role="radio"
                    aria-checked={selected}
                    className={`rn-rm-tpl-item ${
                      selected ? 'is-selected' : ''
                    }`.trim()}
                    onClick={() => setSelectedTemplateId(tpl.id)}
                  >
                    <span className="rn-rm-tpl-item__code">{tpl.code}</span>
                    <div className="rn-rm-tpl-item__body">
                      <strong>{tpl.name}</strong>
                      <span>{tpl.tagline}</span>
                    </div>
                    <span className="rn-mono-note">{tpl.horizonLabel}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Right: Live Blueprint Preview & Configuration */}
          <div className="rn-rm-setup__preview-col">
            <span className="rn-eyebrow">
              // BLUEPRINT PREVIEW · {selectedTemplate.defaultScale.toUpperCase()} SCALE
            </span>
            <h3 className="rn-section__title">{selectedTemplate.name}</h3>
            <p className="rn-rm-setup__desc">{selectedTemplate.summary}</p>

            <div className="rn-rm-setup__structure">
              <div className="rn-rm-setup__statuses">
                {selectedTemplate.statuses.map((st) => (
                  <span key={st.key} className="rn-badge">
                    {st.name}
                  </span>
                ))}
              </div>

              <ul className="rn-rm-setup__stage-list">
                {selectedTemplate.stages.slice(0, 7).map((st) => (
                  <li
                    key={st.key}
                    className={st.parentKey ? 'is-sub' : undefined}
                  >
                    <span>{st.parentKey ? '├─' : '●'}</span>
                    <span>{st.title}</span>
                  </li>
                ))}
                {selectedTemplate.milestones.map((ms) => (
                  <li key={ms.title} className="is-milestone">
                    <span>◇</span>
                    <span>Milestone — {ms.title}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rn-field-row">
              <label className="rn-field">
                <span>Roadmap title</span>
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  placeholder={selectedTemplate.name}
                  className="rn-input rn-input--sm"
                />
              </label>

              <label className="rn-field">
                <span>Start anchor</span>
                <input
                  type="date"
                  value={anchorDate}
                  onChange={(e) => setAnchorDate(e.target.value || todayDate)}
                  className="rn-input rn-input--sm"
                />
              </label>
            </div>

            <div className="rn-rm-setup__foot">
              {onCancel && (
                <Button type="button" variant="ghost" onClick={onCancel}>
                  Cancel
                </Button>
              )}
              {onDeleteCustomTemplate && selectedTemplate.category === 'custom' && (
                <Button type="button" variant="ghost" onClick={() => onDeleteCustomTemplate(selectedTemplate.id)}>
                  Delete template
                </Button>
              )}
              <Button type="submit" variant="primary">
                Use {selectedTemplate.name}
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  )
}
