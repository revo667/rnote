import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Background, BackgroundVariant, ConnectionMode, ReactFlow, SelectionMode, type Edge, type OnEdgesChange, type OnNodesChange, type ReactFlowInstance, type Viewport } from '@xyflow/react'
import '@xyflow/react/dist/base.css'
import { Button } from '../../../components/primitives/Button'
import { Dialog } from '../../../components/primitives/Dialog'
import { MenuItem, MenuSeparator } from '../../../components/primitives/Menu'
import { addDays } from '../../../domain/dates'
import { tagsOf } from '../../../domain/text'
import * as vault from '../../../stores/vault'
import type { MindCard } from '../records'
import type { RoadmapStage } from '../roadmap/types'
import { DateInput } from '../roadmap/DateInput'
import { ColorPicker, PlanShell, type PlanViewProps } from '../shared'
import { CARD, GRID, difference, facing, matches, snap, splitCard, type Filter, type Snapshot } from './board'
import { CardMenu } from './CardMenu'
import { Board, MindCardNode, type BoardContext, type CardNode } from './MindCardNode'

const nodeTypes = { card: MindCardNode }
const DEPTH = 100
const NO_FILTER: Filter = { text: '', tag: '', days: 0 }

type Asking = { kind: 'date'; card: MindCard; date: string; time: string } | { kind: 'roadmap'; card: MindCard } | { kind: 'label'; edge: string; label: string }

const toNode = (card: MindCard, old?: CardNode): CardNode => ({
  ...old,
  id: card.id,
  type: 'card',
  data: { card },
  // A card in the hand stays there
  ...(old?.dragging || old?.resizing ? {} : { position: { x: card.x, y: card.y }, width: card.width, height: card.height }),
}) as CardNode

export function MindnotesView(props: PlanViewProps) {
  const { plan, today, timezone, notes, tasks, events, onBack, onAskAI, onOpenNote, onOpenTask, onOpenEvent } = props
  const allCards = vault.useVault((s) => s.records.mind_cards)
  const allEdges = vault.useVault((s) => s.records.mind_edges)
  const roadmaps = vault.useVault((s) => s.roadmaps).filter((r) => r.spaceId === plan.spaceId)
  const cards = useMemo(() => allCards.filter((c) => c.planId === plan.id), [allCards, plan.id])
  const links = useMemo(() => allEdges.filter((e) => e.planId === plan.id), [allEdges, plan.id])

  const flow = useRef<ReactFlowInstance<CardNode, Edge> | null>(null)
  const [nodes, setNodes] = useState<CardNode[]>(() => cards.map((c) => toNode(c)))
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<string | null>(null)
  const [linking, setLinking] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [coloring, setColoring] = useState(false)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [filter, setFilter] = useState(NO_FILTER)
  const [boards] = useState(() => (vault.useVault.getState().settings.boards as Record<string, Viewport> | undefined) ?? {})

  /* ---- Undo ---- */

  const past = useRef<Snapshot[]>([])
  const future = useRef<Snapshot[]>([])
  const last = useRef({ kind: '', at: 0 })
  const [, showHistory] = useState(0)
  const shown = useCallback((): Snapshot => {
    const { mind_cards, mind_edges } = vault.useVault.getState().records
    return { cards: mind_cards.filter((c) => c.planId === plan.id), edges: mind_edges.filter((e) => e.planId === plan.id) }
  }, [plan.id])
  /** Keeps the board as it is before a change. Changes of one kind in quick succession are one step. */
  const remember = useCallback(
    (kind = '') => {
      const now = Date.now()
      const goesOn = kind && kind === last.current.kind && now - last.current.at < 800
      last.current = { kind, at: now }
      if (goesOn) return
      past.current = [...past.current.slice(1 - DEPTH), shown()]
      future.current = []
      showHistory((n) => n + 1)
    },
    [shown],
  )
  const travel = useCallback(
    (from: typeof past, to: typeof past) => {
      const target = from.current.pop()
      if (!target) return
      const now = shown()
      to.current.push(now)
      last.current = { kind: '', at: 0 }
      const { cards, edges, removed } = difference(now, target)
      vault.putRecords('mind_cards', cards)
      vault.putRecords('mind_edges', edges)
      if (removed.length) void vault.deleteRecords(removed)
      setEditing(null)
      showHistory((n) => n + 1)
    },
    [shown],
  )
  const undo = useCallback(() => travel(past, future), [travel])
  const redo = useCallback(() => travel(future, past), [travel])
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, textarea, select, [role="dialog"], .cm-editor')) return
      if (e.key === 'Escape') setLinking(null)
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 'z') return
      e.preventDefault()
      if (e.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [undo, redo])

  /* ---- Cards ---- */

  const patch = (ids: string[], fields: Partial<MindCard>) =>
    vault.putRecords('mind_cards', shown().cards.filter((c) => ids.includes(c.id)).map((c) => ({ ...c, ...fields, updatedAt: new Date().toISOString() })))
  const newCard = (fields: Partial<MindCard>): MindCard => {
    const now = new Date().toISOString()
    return { id: crypto.randomUUID(), planId: plan.id, content: '', x: 0, y: 0, ...CARD, color: null, tags: [], noteId: null, taskId: null, eventId: null, createdAt: now, updatedAt: now, ...fields }
  }
  const addAt = (x: number, y: number) => {
    const at = flow.current!.screenToFlowPosition({ x, y }, { snapToGrid: false })
    const card = newCard({ x: snap(at.x - CARD.width / 2), y: snap(at.y - CARD.height / 2) })
    remember()
    setFilter(NO_FILTER)
    vault.putRecord('mind_cards', card)
    setEditing(card.id)
  }
  const canvas = useRef<HTMLDivElement>(null)
  const addInMiddle = () => {
    const box = canvas.current!.getBoundingClientRect()
    // Next to the last one when that is still there
    const step = (cards.length % 6) * GRID
    addAt(box.left + box.width / 2 + step, box.top + box.height / 2 + step)
  }
  const remove = (cardIds: string[], edgeIds: string[] = []) => {
    if (!cardIds.length && !edgeIds.length) return
    remember()
    void vault.deleteRecords([...edgeIds.map((id) => ({ table: 'mind_edges' as const, id })), ...cardIds.map((id) => ({ table: 'mind_cards' as const, id }))])
  }
  const connect = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return
    const known = shown().edges.some((e) => (e.sourceId === sourceId && e.targetId === targetId) || (e.sourceId === targetId && e.targetId === sourceId))
    if (known) return
    remember()
    vault.putRecord('mind_edges', { id: crypto.randomUUID(), planId: plan.id, sourceId, targetId, label: '' })
  }
  const duplicate = (ids: string[]) => {
    remember()
    const copies = new Map(cards.filter((c) => ids.includes(c.id)).map((c) => [c.id, newCard({ content: c.content, tags: c.tags, color: c.color, width: c.width, height: c.height, x: c.x + GRID * 2, y: c.y + GRID * 2 })]))
    vault.putRecords('mind_cards', [...copies.values()])
    vault.putRecords(
      'mind_edges',
      links.flatMap((e) => {
        const [a, b] = [copies.get(e.sourceId), copies.get(e.targetId)]
        return a && b ? [{ ...e, id: crypto.randomUUID(), sourceId: a.id, targetId: b.id }] : []
      }),
    )
  }

  /* ---- The flow shows the cards. What is moved or resized there is written back. ---- */

  useEffect(() => {
    setNodes((old) => {
      const known = new Map(old.map((n) => [n.id, n]))
      return cards.map((c) => toNode(c, known.get(c.id)))
    })
  }, [cards])
  useEffect(() => {
    if (nodes.some((n) => n.dragging || n.resizing)) return
    const now = new Map(shown().cards.map((c) => [c.id, c]))
    const moved = nodes.flatMap((n) => {
      const card = now.get(n.id)
      // One that changed in the vault is shown in a moment
      if (!card || card !== n.data.card) return []
      const [x, y, width, height] = [n.position.x, n.position.y, n.width ?? card.width, n.height ?? card.height]
      return x === card.x && y === card.y && width === card.width && height === card.height ? [] : [{ ...card, x, y, width, height, updatedAt: new Date().toISOString() }]
    })
    if (!moved.length) return
    remember('move')
    vault.putRecords('mind_cards', moved)
  }, [nodes, shown, remember])

  const onNodesChange: OnNodesChange<CardNode> = useCallback((changes) => setNodes((old) => changes.applyTo(old)), [])
  const edges = useMemo<Edge[]>(() => {
    const byId = new Map(cards.map((c) => [c.id, c]))
    return links.flatMap((e) => {
      const [a, b] = [byId.get(e.sourceId), byId.get(e.targetId)]
      if (!a || !b) return []
      const [sourceHandle, targetHandle] = facing(a, b)
      return [{ id: e.id, source: a.id, target: b.id, sourceHandle, targetHandle, label: e.label || undefined, selected: picked.has(e.id), interactionWidth: 24 }]
    })
  }, [links, cards, picked])
  const onEdgesChange: OnEdgesChange<Edge> = (changes) => setPicked(new Set(changes.applyTo(edges).filter((e) => e.selected).map((e) => e.id)))

  /* ---- Filter ---- */

  const tags = useMemo(() => [...new Set(cards.flatMap((c) => c.tags))].sort((a, b) => a.localeCompare(b)), [cards])
  const filtering = !!filter.text.trim() || !!filter.tag || filter.days > 0
  const dimmed = useMemo(() => new Set(filtering ? cards.filter((c) => !matches(c, filter, Date.now())).map((c) => c.id) : []), [cards, filter, filtering])
  const found = cards.length - dimmed.size

  /* ---- What a card can become ---- */

  const noteOf = (c: MindCard) => notes.find((n) => n.id === c.noteId && !n.trashed)
  const taskOf = (c: MindCard) => tasks.find((t) => t.id === c.taskId)
  const eventOf = (c: MindCard) => events.find((e) => e.eventId === c.eventId)
  const toNote = (c: MindCard) => {
    const { title, body } = splitCard(c.content)
    patch([c.id], { noteId: vault.createNote({ spaceId: plan.spaceId, title, content: body && body + '\n' }) })
    vault.notify(`“${title}” is a note now`)
  }
  const toTask = async (c: MindCard) => {
    const { title } = splitCard(c.content)
    const taskId = await vault.createTask({ spaceId: plan.spaceId, noteId: null, title, priority: 'none', dueDate: null, dueTime: null, durationMinutes: null })
    if (!taskId) return
    patch([c.id], { taskId })
    vault.notify(`“${title}” is in your tasks`)
  }
  const toEvent = async (c: MindCard, date: string, time: string) => {
    const { title, body } = splitCard(c.content)
    const id = crypto.randomUUID()
    const hour = Number(time.slice(0, 2))
    const done = await vault.saveEvent({
      id,
      spaceId: plan.spaceId,
      noteId: noteOf(c)?.id ?? null,
      title,
      category: 'personal',
      allDay: !time,
      startDate: date,
      startTime: time || '00:00',
      endDate: time && hour === 23 ? addDays(date, 1) : date,
      endTime: time ? `${String((hour + 1) % 24).padStart(2, '0')}:${time.slice(3, 5)}` : '00:00',
      timezone,
      location: null,
      notes: body || null,
    })
    if (!done) return
    patch([c.id], { eventId: id })
    vault.notify(`“${title}” is in the calendar`)
  }
  const toRoadmap = (c: MindCard, roadmapId: string) => {
    const roadmap = vault.useVault.getState().roadmaps.find((r) => r.id === roadmapId)
    const status = roadmap?.statuses.find((s) => s.kind === 'backlog') ?? roadmap?.statuses[0]
    if (!roadmap || !status) return
    const { title, body } = splitCard(c.content)
    const stage: RoadmapStage = {
      id: `stage-${crypto.randomUUID()}`,
      roadmapId,
      parentId: null,
      title,
      description: body,
      statusId: status.id,
      priority: 'medium',
      startDate: null,
      endDate: null,
      completedAt: null,
      progress: 0,
      order: Math.max(0, ...roadmap.stages.map((s) => s.order)) + 1,
      taskIds: taskOf(c) ? [c.taskId!] : [],
      noteIds: noteOf(c) ? [c.noteId!] : [],
      dependencyIds: [],
      tags: c.tags,
    }
    vault.editRoadmap({ ...roadmap, updatedAt: new Date().toISOString(), stages: [...roadmap.stages, stage] })
    vault.notify(`“${title}” is a stage of “${roadmap.title || 'Untitled roadmap'}”`)
  }

  const board: BoardContext = {
    editing,
    dimmed,
    edit: (id) => {
      if (id) remember('edit')
      setEditing(id)
    },
    write: (id, content) => patch([id], { content, tags: tagsOf(content) }),
    openMenu: (id, x, y) => {
      setColoring(false)
      setMenu({ id, x, y })
    },
    links: (c) => [
      ...(noteOf(c) ? [{ label: 'Note', open: () => onOpenNote(c.noteId!) }] : []),
      ...(taskOf(c) ? [{ label: taskOf(c)!.completed ? '✓ Task' : 'Task', open: () => onOpenTask(c.taskId!) }] : []),
      ...(eventOf(c) ? [{ label: 'Event', open: () => onOpenEvent(c.eventId!) }] : []),
    ],
  }

  const card = cards.find((c) => c.id === menu?.id)
  const selected = nodes.filter((n) => n.selected).map((n) => n.id)
  /** The menu of a selected card is about all that are selected */
  const chosen = card ? (selected.includes(card.id) ? selected : [card.id]) : []
  const many = chosen.length > 1 ? ` ${chosen.length} cards` : ''
  const item = (title: string, onSelect: () => void, more: { danger?: boolean; disabled?: boolean } = {}) => (
    <MenuItem
      key={title}
      title={title}
      {...more}
      onSelect={() => {
        setMenu(null)
        onSelect()
      }}
    />
  )

  return (
    <PlanShell
      plan={plan}
      facts={`${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`}
      wide
      onBack={onBack}
      onAskAI={onAskAI}
      actions={
        <Button size="sm" variant="primary" onClick={addInMiddle}>
          + New card
        </Button>
      }
    >
      <div className="rn-plan-bar">
        <input type="search" className="rn-input rn-input--sm" value={filter.text} onChange={(e) => setFilter({ ...filter, text: e.target.value })} placeholder="Search cards…" aria-label="Search cards" />
        <select className="rn-select" aria-label="Tag" value={filter.tag} onChange={(e) => setFilter({ ...filter, tag: e.target.value })}>
          <option value="">All tags</option>
          {tags.map((t) => (
            <option key={t} value={t}>
              #{t}
            </option>
          ))}
        </select>
        <select className="rn-select" aria-label="Made" value={filter.days} onChange={(e) => setFilter({ ...filter, days: Number(e.target.value) })}>
          <option value={0}>Any time</option>
          <option value={1}>Last 24 hours</option>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
        </select>
        {filtering && (
          <>
            <span className="rn-mono-note" role="status">
              {found} found
            </span>
            <button type="button" className="rn-link-btn" disabled={!found} onClick={() => void flow.current?.fitView({ nodes: cards.filter((c) => !dimmed.has(c.id)), maxZoom: 1, padding: 0.2 })}>
              Show them
            </button>
          </>
        )}
        <div className="rn-plan-bar rn-plan-bar__end">
          <Button size="sm" variant="ghost" disabled={!past.current.length} onClick={undo} title="⌘Z">
            Undo
          </Button>
          <Button size="sm" variant="ghost" disabled={!future.current.length} onClick={redo} title="⇧⌘Z">
            Redo
          </Button>
          <Button size="sm" variant="outline" aria-label="Zoom out" onClick={() => void flow.current?.zoomOut()}>
            −
          </Button>
          <Button size="sm" variant="outline" aria-label="Zoom in" onClick={() => void flow.current?.zoomIn()}>
            +
          </Button>
          <Button size="sm" variant="outline" disabled={!cards.length} onClick={() => void flow.current?.fitView({ maxZoom: 1, padding: 0.15 })}>
            Fit
          </Button>
        </div>
      </div>

      <div ref={canvas} className={`rn-mind ${linking ? 'is-linking' : ''}`.trim()}>
        <Board value={board}>
          <ReactFlow<CardNode, Edge>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onInit={(instance) => {
              flow.current = instance
            }}
            defaultViewport={boards[plan.id]}
            fitView={!boards[plan.id]}
            fitViewOptions={{ maxZoom: 1, padding: 0.15 }}
            onMoveEnd={(_, viewport) => vault.saveSetting('boards', { ...(vault.useVault.getState().settings.boards as object | undefined), [plan.id]: viewport })}
            minZoom={0.15}
            maxZoom={2}
            snapToGrid
            snapGrid={[GRID, GRID]}
            panOnScroll
            zoomOnDoubleClick={false}
            selectionKeyCode="Shift"
            selectionMode={SelectionMode.Partial}
            multiSelectionKeyCode={['Meta', 'Shift']}
            deleteKeyCode={['Backspace', 'Delete']}
            onBeforeDelete={({ nodes, edges }) => {
              // The vault deletes them, with the lines that hang on a card
              const ids = nodes.map((n) => n.id)
              remove(ids, edges.filter((e) => !ids.includes(e.source) && !ids.includes(e.target)).map((e) => e.id))
              return Promise.resolve(false)
            }}
            connectionMode={ConnectionMode.Loose}
            onConnect={({ source, target }) => connect(source, target)}
            onNodeClick={(_, node) => {
              if (!linking) return
              connect(linking, node.id)
              setLinking(null)
            }}
            onPaneClick={() => setLinking(null)}
            onDoubleClick={(e) => {
              if ((e.target as HTMLElement).classList.contains('react-flow__pane')) addAt(e.clientX, e.clientY)
            }}
            onEdgeDoubleClick={(_, edge) => setAsking({ kind: 'label', edge: edge.id, label: String(edge.label ?? '') })}
            aria-label="Board"
          >
            <Background variant={BackgroundVariant.Dots} gap={GRID} size={1.2} color="color-mix(in srgb, var(--muted) 45%, var(--border))" />
          </ReactFlow>
        </Board>
        {linking && <div className="rn-mind-hint rn-mind-hint--top">Click the card to connect to. Esc cancels.</div>}
        {!cards.length && <div className="rn-mind-hint">Double-click anywhere to write down an idea.</div>}
      </div>
      <span className="rn-mono-note">Double-click adds a card · Drag a dot on its edge to connect · Shift-drag selects · Double-click a line to name it</span>

      {menu && card && (
        <CardMenu key={`${coloring}`} x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          {coloring ? (
            <div style={{ padding: 8 }}>
              <ColorPicker
                value={card.color}
                onChange={(color) => {
                  remember()
                  patch(chosen, { color })
                  setMenu(null)
                }}
              />
            </div>
          ) : (
            <>
              {!many && item('Edit', () => board.edit(card.id))}
              <MenuItem title={`Change color${many && ' of' + many}`} onSelect={() => setColoring(true)} />
              {!many && item('Connect to…', () => setLinking(card.id), { disabled: cards.length < 2 })}
              {!many && (
                <>
                  <MenuSeparator />
                  {noteOf(card) ? item('Open note', () => onOpenNote(card.noteId!)) : item('Convert to note', () => toNote(card), { disabled: !card.content.trim() })}
                  {taskOf(card) ? item('Open task', () => onOpenTask(card.taskId!)) : item('Create task', () => void toTask(card), { disabled: !card.content.trim() })}
                  {eventOf(card) ? item('Open event', () => onOpenEvent(card.eventId!)) : item('Add to calendar…', () => setAsking({ kind: 'date', card, date: today, time: '' }), { disabled: !card.content.trim() })}
                  {item('Add to roadmap…', () => setAsking({ kind: 'roadmap', card }), { disabled: !card.content.trim() || !roadmaps.length })}
                </>
              )}
              {item(
                many ? `Ask AI about${many}` : 'Ask AI',
                () => onAskAI(cards.filter((c) => chosen.includes(c.id) && c.content.trim()).map((c) => c.content.trim().split('\n').map((l) => '> ' + l).join('\n')).join('\n\n') + '\n\n'),
                { disabled: !cards.some((c) => chosen.includes(c.id) && c.content.trim()) },
              )}
              <MenuSeparator />
              {item(`Duplicate${many}`, () => duplicate(chosen))}
              {item(`Delete${many}`, () => remove(chosen), { danger: true })}
            </>
          )}
        </CardMenu>
      )}

      {asking && (
        <Dialog
          open
          onClose={() => setAsking(null)}
          title={asking.kind === 'date' ? 'Add to calendar' : asking.kind === 'roadmap' ? 'Add to roadmap' : 'Name this line'}
          maxWidth={420}
          footer={
            <>
              <Button variant="ghost" onClick={() => setAsking(null)}>
                Cancel
              </Button>
              {asking.kind !== 'roadmap' && (
                <Button type="submit" form="rn-mind-form" variant="primary">
                  {asking.kind === 'date' ? 'Add' : 'Save'}
                </Button>
              )}
            </>
          }
        >
          <form
            id="rn-mind-form"
            className="rn-form-grid"
            onSubmit={(e) => {
              e.preventDefault()
              setAsking(null)
              if (asking.kind === 'date') void toEvent(asking.card, asking.date, asking.time)
              if (asking.kind === 'label') {
                remember()
                vault.patchRecord('mind_edges', asking.edge, { label: asking.label.trim() })
              }
            }}
          >
            {asking.kind === 'date' && (
              <div className="rn-plan-fields">
                <label className="rn-field">
                  Day
                  <DateInput className="rn-input" value={asking.date} onCommit={(date) => date && setAsking({ ...asking, date })} />
                </label>
                <label className="rn-field">
                  Time (optional)
                  <input type="time" className="rn-input" value={asking.time} onChange={(e) => setAsking({ ...asking, time: e.target.value })} />
                </label>
              </div>
            )}
            {asking.kind === 'label' && (
              <label className="rn-field">
                Name
                <input className="rn-input" value={asking.label} onChange={(e) => setAsking({ ...asking, label: e.target.value })} placeholder="leads to" />
              </label>
            )}
            {asking.kind === 'roadmap' &&
              roadmaps.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="rn-plan-choice"
                  onClick={() => {
                    setAsking(null)
                    toRoadmap(asking.card, r.id)
                  }}
                >
                  {r.title || 'Untitled roadmap'}
                  <span>{r.stages.length} stages</span>
                </button>
              ))}
          </form>
        </Dialog>
      )}
    </PlanShell>
  )
}
