import { useEffect, useId, useMemo, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { useVisuals } from '../../components/layout/AppShell'
import { COLORS } from '../../domain/looks'
import type { CalendarEventItem, ContextMention, NoteDocument, TaskItem } from '../../design/types'
import { patchRecord } from '../../stores/vault'
import { numberOf } from './logic'
import type { PlanRecord } from './records'
import { PLANNING_TEMPLATE_CATALOG } from './types'

/** What every plan needs from the rest of the app */
export interface PlanViewProps {
  plan: PlanRecord
  today: string
  timezone: string
  notes: NoteDocument[]
  tasks: TaskItem[]
  events: CalendarEventItem[]
  onBack: () => void
  onOpenNote: (id: string) => void
  onOpenTask: (id: string) => void
  onOpenEvent: (id: string) => void
  onToggleTask: (id: string) => void
  onAskAI: (text: string, mentions?: ContextMention[]) => void
  onConfirm: (request: { title: string; detail: string; action: string; onConfirm: () => void }) => void
}

export const planMention = (plan: { id: string; title: string }): ContextMention => ({ id: plan.id, kind: 'plan', label: plan.title || 'Untitled plan', meta: 'Plan' })

/** The head of a plan: the way back, its name, and its pages */
export function PlanShell<T extends string>({
  plan,
  facts,
  tabs,
  tab,
  onTab,
  onBack,
  onAskAI,
  actions,
  wide,
  children,
}: {
  plan: PlanRecord
  facts: string
  tabs?: Record<T, string>
  tab?: T
  onTab?: (tab: T) => void
  onBack: () => void
  onAskAI: PlanViewProps['onAskAI']
  actions?: ReactNode
  wide?: boolean
  children: ReactNode
}) {
  const { Icon } = useVisuals()
  const meta = PLANNING_TEMPLATE_CATALOG.find((t) => t.id === plan.template)!
  return (
    <div className={`rn-page rn-rm-view rn-plan-view ${wide ? 'rn-plan-view--wide' : ''}`.trim()}>
      <header className="rn-rm-header">
        <div className="rn-rm-header__left">
          <div className="rn-rm-header__crumbs">
            <button type="button" className="rn-rm-back-btn" onClick={onBack}>
              <Icon name="chevron-left" size={13} />
              <span>Planning</span>
            </button>
            <span className="rn-eyebrow">
              // {meta.code} {meta.name} · {facts}
            </span>
          </div>
          <div className="rn-rm-header__title-row">
            <input
              type="text"
              value={plan.title}
              placeholder={`Untitled ${meta.name}`}
              onChange={(e) => patchRecord('plans', plan.id, { title: e.target.value, updatedAt: new Date().toISOString() })}
              aria-label="Plan title"
              className="rn-rm-header__title-input"
            />
          </div>
        </div>
        <div className="rn-rm-header__actions">
          <button type="button" className="rn-link-btn" title="Attaches this plan to the chat. Nothing is sent before you press send." onClick={() => onAskAI('', [planMention(plan)])}>
            Ask AI about this plan
          </button>
          {actions}
        </div>
      </header>
      {tabs && tab && (
        <nav className="rn-rm-mode-bar" aria-label={`${meta.name} views`}>
          <div className="rn-rm-mode-tabs" role="tablist">
            {(Object.keys(tabs) as T[]).map((id) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`rn-rm-mode-tab ${tab === id ? 'is-active' : ''}`.trim()} onClick={() => onTab?.(id)}>
                {tabs[id]}
              </button>
            ))}
          </div>
        </nav>
      )}
      {children}
    </div>
  )
}

export function Section({ eyebrow, title, action, children }: { eyebrow?: string; title: string; action?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section className="rn-section" aria-labelledby={id}>
      <div className="rn-section__head">
        <div>
          {eyebrow && <span className="rn-eyebrow">// {eyebrow}</span>}
          <h2 id={id} className="rn-section__title">
            {title}
          </h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export function Stat({ label, value, unit, target, children }: { label: string; value: ReactNode; unit?: string; target?: number | null; children?: ReactNode }) {
  const share = target && typeof value === 'number' ? Math.min(100, Math.round((value / target) * 100)) : null
  return (
    <div className="rn-plan-stat">
      <span className="rn-mono-note">{label}</span>
      <strong>
        {value}
        {unit && value !== '—' && <small> {unit}</small>}
      </strong>
      {share !== null && (
        <>
          <Meter value={share} label={`${label}: ${share}% of the target`} />
          <span className="rn-mono-note">
            of {target} {unit}
          </span>
        </>
      )}
      {children}
    </div>
  )
}

export function Meter({ value, label }: { value: number; label: string }) {
  return (
    <span className="rn-rm-meter" role="img" aria-label={label}>
      <span className="rn-rm-meter__fill" style={{ width: `${value}%` }} />
    </span>
  )
}

export function Check({ checked, label, onChange, small }: { checked: boolean; label: string; onChange: () => void; small?: boolean }) {
  const { Icon } = useVisuals()
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} className={`rn-checkbox ${small ? 'rn-checkbox--sm' : ''} ${checked ? 'is-checked' : ''}`} onClick={onChange}>
      {checked && <Icon name="check" size={11} />}
    </button>
  )
}

/** Small button with only an icon */
export function IconAction({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  const { Icon } = useVisuals()
  return (
    <button type="button" className="rn-icon-btn rn-icon-btn--sm rn-icon-btn--ghost" aria-label={label} title={label} onClick={onClick}>
      <Icon name={icon} size={13} />
    </button>
  )
}

type Input = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>

/** A number that may be missing. A half typed one such as "7," stays in the field, until the value is changed from elsewhere. */
export function NumberField({ value, onCommit, whole, className = 'rn-input rn-input--sm', ...rest }: Input & { value: number | null; onCommit: (value: number | null) => void; whole?: boolean }) {
  const [typed, setDraft] = useState<string | null>(null)
  const draft = typed !== null && numberOf(typed, whole) === value ? typed : null
  return (
    <input
      {...rest}
      type="text"
      inputMode={whole ? 'numeric' : 'decimal'}
      className={className}
      value={draft ?? value ?? ''}
      onChange={(e) => {
        const text = e.target.value
        setDraft(text)
        const next = numberOf(text, whole)
        if (next !== null || !text.trim()) onCommit(next)
      }}
      onBlur={() => setDraft(null)}
    />
  )
}

/** One line of text that becomes an item with Enter */
export function AddLine({ placeholder, onAdd, label = 'Add' }: { placeholder: string; onAdd: (text: string) => void; label?: string }) {
  const [text, setText] = useState('')
  return (
    <form
      className="rn-plan-add"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        onAdd(text.trim())
        setText('')
      }}
    >
      <input className="rn-input rn-input--sm" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      <button type="submit" className="rn-link-btn" disabled={!text.trim()}>
        {label}
      </button>
    </form>
  )
}

export function ColorPicker({ value, onChange }: { value: string | null; onChange: (color: string | null) => void }) {
  return (
    <div className="rn-plan-colors" role="radiogroup" aria-label="Color">
      {[null, ...COLORS].map((color) => (
        <button key={color ?? 'none'} type="button" role="radio" aria-checked={value === color} aria-label={color ?? 'No color'} title={color ?? 'No color'} data-color={color ?? undefined} className="rn-plan-swatch" onClick={() => onChange(color)} />
      ))}
    </div>
  )
}

/** Notes or tasks that belong to something in a plan. One that was deleted is left out. */
export function Links({
  kind,
  ids,
  items,
  onChange,
  onOpen,
  onToggle,
  children,
}: {
  kind: 'note' | 'task'
  ids: string[]
  items: { id: string; title: string; completed?: boolean; dueLabel?: string | null }[]
  onChange: (ids: string[]) => void
  onOpen: (id: string) => void
  onToggle?: (id: string) => void
  children?: ReactNode
}) {
  const linked = ids.map((id) => items.find((x) => x.id === id)).filter((x) => !!x)
  const free = items.filter((x) => !ids.includes(x.id) && !x.completed)
  return (
    <div className="rn-plan-links">
      {linked.map((x) => (
        <div key={x.id} className="rn-plan-line">
          {onToggle && <Check small checked={!!x.completed} label={`Toggle “${x.title}”`} onChange={() => onToggle(x.id)} />}
          <button type="button" className="rn-link-btn" onClick={() => onOpen(x.id)}>
            {kind === 'note' ? `[[${x.title}]]` : x.title}
          </button>
          {x.dueLabel && <span className="rn-mono-note">{x.dueLabel}</span>}
          <IconAction icon="close" label={`Unlink “${x.title}”`} onClick={() => onChange(ids.filter((id) => id !== x.id))} />
        </div>
      ))}
      {free.length > 0 && (
        <select className="rn-select" value="" aria-label={`Link a ${kind}`} onChange={(e) => e.target.value && onChange([...ids, e.target.value])}>
          <option value="">Link a {kind}…</option>
          {free.map((x) => (
            <option key={x.id} value={x.id}>
              {x.title}
            </option>
          ))}
        </select>
      )}
      {children}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rn-empty-inline">{children}</p>
}

/* ---- Charts with one series. Every value is also in the table below. ---- */

export interface Point {
  label: string
  /** Null leaves a gap */
  value: number | null
}

const [WIDTH, HEIGHT, LEFT, BOTTOM, TOP] = [640, 170, 40, 20, 12]

/** Round steps for the axis, up to four of them */
function scale(low: number, high: number): number[] {
  const span = high - low || Math.abs(high) || 1
  const raw = span / 3
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= raw)!
  const ticks: number[] = []
  for (let i = Math.floor(low / step); i <= Math.ceil(high / step); i++) ticks.push(Number((i * step).toPrecision(10)))
  return ticks.length > 1 ? ticks : [low, low + step]
}

export function Chart({ title, kind, points, unit, target }: { title: string; kind: 'bar' | 'line'; points: Point[]; unit: string; target?: number | null }) {
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => setAt(null), [points.length])
  const known = points.flatMap((p) => (p.value === null ? [] : [p.value]))
  const ticks = useMemo(() => {
    const all = [...known, ...(target ? [target] : [])]
    // Bars start at zero. A line of weights would be flat that way.
    return all.length ? scale(kind === 'bar' ? 0 : Math.min(...all), Math.max(...all)) : [0, 1]
  }, [points, target, kind])
  if (!known.some((v) => v !== 0)) return <Empty>{title}: nothing to show yet.</Empty>

  const [low, high] = [ticks[0], ticks[ticks.length - 1]]
  const slot = (WIDTH - LEFT) / points.length
  const x = (i: number) => LEFT + slot * (i + 0.5)
  const y = (v: number) => TOP + (1 - (v - low) / (high - low)) * (HEIGHT - TOP - BOTTOM)
  const every = Math.ceil(points.length / 8)
  const width = Math.max(1, Math.min(24, slot - 2))
  const bar = (i: number, v: number) => {
    const [l, r, t, b] = [x(i) - width / 2, x(i) + width / 2, y(v), y(low)]
    const round = Math.min(4, width / 2, b - t)
    return `M${l} ${b}V${t + round}Q${l} ${t} ${l + round} ${t}H${r - round}Q${r} ${t} ${r} ${t + round}V${b}Z`
  }
  // Days without a value are skipped, the line goes on to the next one
  const dots = points.flatMap((p, i) => (p.value === null ? [] : [[x(i), y(p.value)]]))
  const shown = at === null ? null : points[at]
  const show = (v: number | null) => (v === null ? 'No entry' : `${v} ${unit}`)

  return (
    <figure className="rn-plan-chart">
      <figcaption>
        <strong>{title}</strong>
        <span className="rn-mono-note" aria-live="polite">
          {shown ? `${shown.label} · ${show(shown.value)}` : unit}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`${title}: ${known.length} values from ${Math.min(...known)} to ${Math.max(...known)} ${unit}`}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const i = Math.floor((((e.clientX - box.left) / box.width) * WIDTH - LEFT) / slot)
          setAt(i >= 0 && i < points.length ? i : null)
        }}
        onPointerLeave={() => setAt(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={LEFT} x2={WIDTH} y1={y(t)} y2={y(t)} className="rn-plan-chart__grid" />
            <text x={LEFT - 6} y={y(t) + 3} textAnchor="end">
              {t >= 10000 ? `${t / 1000}k` : t}
            </text>
          </g>
        ))}
        {points.map((p, i) => i % every === 0 && <text key={i} x={x(i)} y={HEIGHT - 5} textAnchor="middle">{p.label}</text>)}
        {at !== null && <rect x={x(at) - slot / 2} y={TOP} width={slot} height={HEIGHT - TOP - BOTTOM} className="rn-plan-chart__hover" />}
        {kind === 'bar' && points.map((p, i) => p.value !== null && p.value > 0 && <path key={i} d={bar(i, p.value)} className="rn-plan-chart__bar" />)}
        {kind === 'line' && (
          <>
            <polyline points={dots.map((d) => d.join(',')).join(' ')} className="rn-plan-chart__line" />
            {dots.length < 40 && dots.map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r={4} className="rn-plan-chart__dot" />)}
          </>
        )}
        {target ? (
          <>
            <line x1={LEFT} x2={WIDTH} y1={y(target)} y2={y(target)} className="rn-plan-chart__target" />
            <text x={WIDTH} y={y(target) - 4} textAnchor="end">
              Target {target}
            </text>
          </>
        ) : null}
      </svg>
      <details>
        <summary>Show as table</summary>
        <table>
          <tbody>
            {points.map((p, i) => p.value !== null && (
              <tr key={i}>
                <th scope="row">{p.label}</th>
                <td>{show(p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
