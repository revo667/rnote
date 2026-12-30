import type { MindCard, MindEdge } from '../records'

/* What the board works out from its cards. Nothing here touches the screen or the store. */

export const GRID = 20
export const CARD = { width: 200, height: 100 }
export const snap = (n: number) => Math.round(n / GRID) * GRID

export interface Snapshot {
  cards: MindCard[]
  edges: MindEdge[]
}

/** The first line names what a card becomes, the rest is its text. */
export function splitCard(content: string): { title: string; body: string } {
  const lines = content.trim().split('\n')
  const first = lines[0].replace(/^(#{1,6}|[-*+]( \[[ xX]\])?|>)\s+/, '').trim()
  if (first.length <= 80) return { title: first || 'Untitled', body: lines.slice(1).join('\n').trim() }
  return { title: first.slice(0, 79).trimEnd() + '…', body: content.trim() }
}

type Side = 'top' | 'right' | 'bottom' | 'left'

/** The sides of two cards that face each other */
export function facing(a: MindCard, b: MindCard): [Side, Side] {
  const dx = b.x + b.width / 2 - (a.x + a.width / 2)
  const dy = b.y + b.height / 2 - (a.y + a.height / 2)
  // Wide cards have more room above and below
  if (Math.abs(dx) / (a.width + b.width) > Math.abs(dy) / (a.height + b.height)) return dx > 0 ? ['right', 'left'] : ['left', 'right']
  return dy > 0 ? ['bottom', 'top'] : ['top', 'bottom']
}

const same = (a: object, b: object) => {
  const plain = (x: object) => JSON.stringify({ ...x, updatedAt: '', noteId: null, taskId: null, eventId: null })
  return plain(a) === plain(b)
}

/** What has to be written to get from one state of the board to another. Notes, tasks and events made since then stay linked. */
export function difference(now: Snapshot, to: Snapshot) {
  const cards = to.cards.flatMap((card) => {
    const shown = now.cards.find((c) => c.id === card.id)
    if (!shown) return [card]
    return same(shown, card) ? [] : [{ ...card, noteId: shown.noteId, taskId: shown.taskId, eventId: shown.eventId }]
  })
  const edges = to.edges.filter((edge) => {
    const shown = now.edges.find((e) => e.id === edge.id)
    return !shown || !same(shown, edge)
  })
  const removed = [
    ...now.edges.filter((e) => !to.edges.some((x) => x.id === e.id)).map((e) => ({ table: 'mind_edges' as const, id: e.id })),
    ...now.cards.filter((c) => !to.cards.some((x) => x.id === c.id)).map((c) => ({ table: 'mind_cards' as const, id: c.id })),
  ]
  return { cards, edges, removed }
}

export interface Filter {
  text: string
  tag: string
  /** Made in the last days, 0 for any time */
  days: number
}

export function matches(card: MindCard, filter: Filter, now: number): boolean {
  const text = filter.text.trim().toLocaleLowerCase()
  if (text && !card.content.toLocaleLowerCase().includes(text)) return false
  if (filter.tag && !card.tags.includes(filter.tag)) return false
  return !filter.days || now - Date.parse(card.createdAt) <= filter.days * 86_400_000
}
