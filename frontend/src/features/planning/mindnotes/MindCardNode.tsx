import { createContext, useContext, useEffect, useRef } from 'react'
import { Handle, NodeResizer, Position, type Node, type NodeProps } from '@xyflow/react'
import { useVisuals } from '../../../components/layout/AppShell'
import type { MindCard } from '../records'

export type CardNode = Node<{ card: MindCard }, 'card'>

/** What the cards need from the board. Handed around the flow, so a card is not a new node each time. */
export interface BoardContext {
  editing: string | null
  dimmed: Set<string>
  edit: (id: string | null) => void
  write: (id: string, content: string) => void
  openMenu: (id: string, x: number, y: number) => void
  links: (card: MindCard) => { label: string; open: () => void }[]
}
export const Board = createContext<BoardContext | null>(null)

const SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left]

export function MindCardNode({ id, data, selected }: NodeProps<CardNode>) {
  const board = useContext(Board)!
  const { Icon } = useVisuals()
  const { card } = data
  const editing = board.editing === id
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!editing) return
    const end = field.current!.value.length
    field.current!.focus()
    field.current!.setSelectionRange(end, end)
  }, [editing])
  const links = board.links(card)
  return (
    <>
      <NodeResizer isVisible={selected && !editing} minWidth={120} minHeight={60} />
      <div
        className={`rn-mind-card ${board.dimmed.has(id) ? 'is-dimmed' : ''}`.trim()}
        data-color={card.color ?? undefined}
        onDoubleClick={() => board.edit(id)}
        onContextMenu={(e) => {
          e.preventDefault()
          board.openMenu(id, e.clientX, e.clientY)
        }}
      >
        {editing ? (
          <textarea
            ref={field}
            className="nodrag nowheel nopan"
            value={card.content}
            aria-label="Text of the card"
            placeholder="An idea… #tag"
            onChange={(e) => board.write(id, e.target.value)}
            onBlur={() => board.edit(null)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Escape' || (e.key === 'Enter' && e.metaKey)) {
                e.preventDefault()
                board.edit(null)
              }
            }}
          />
        ) : (
          <>
            <div className="rn-mind-card__text">{card.content || <span className="rn-mono-note">Double-click to write</span>}</div>
            <button
              type="button"
              className="rn-icon-btn rn-icon-btn--sm rn-icon-btn--ghost rn-mind-card__more nodrag"
              aria-label="Card menu"
              aria-haspopup="menu"
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect()
                board.openMenu(id, box.left, box.bottom + 4)
              }}
            >
              <Icon name="more" size={13} />
            </button>
          </>
        )}
        {links.length > 0 && (
          <div className="rn-mind-card__links nodrag">
            {links.map((l) => (
              <button key={l.label} type="button" className="rn-link-btn" onClick={l.open}>
                {l.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {SIDES.map((side) => (
        <Handle key={side} id={side} type="source" position={side} />
      ))}
    </>
  )
}
