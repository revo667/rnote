import { useState } from 'react'
import { useVisuals } from '../components/layout/AppShell'
import { Button } from '../components/primitives/Button'
import { Dialog } from '../components/primitives/Dialog'
import type { Look } from '../design/types'
import { COLORS, LOOKS, colorOf, iconOf } from '../domain/looks'

export interface LookRequest {
  kind: 'space' | 'folder'
  title: string
  action: string
  name?: string
  look?: Partial<Look>
  onSave: (name: string, look: Look) => void
  onDelete?: () => void
}

export interface ConfirmRequest {
  title: string
  detail: string
  action: string
  onConfirm: () => void
}

/** Name, icon and color of a space or a folder */
export function LookDialog({ request, onClose }: { request: LookRequest; onClose: () => void }) {
  const { Icon, WorkspaceIdentity } = useVisuals()
  const isFolder = request.kind === 'folder'
  const [name, setName] = useState(request.name ?? '')
  const [icon, setIcon] = useState(iconOf(request.look ?? {}))
  const [color, setColor] = useState(colorOf(request.look ?? {}))
  const [card, setCard] = useState(request.look?.card ?? false)
  // A color that was picked by hand is not replaced by the one of an icon
  const [ownColor, setOwnColor] = useState(color !== null && color !== LOOKS.find((l) => l.icon === icon)?.color)

  const pickIcon = (next: (typeof LOOKS)[number] | null) => {
    setIcon(next?.icon ?? null)
    if (!ownColor) setColor(next?.color ?? null)
    // Someone who picks an icon wants to see it, the card shows it best
    if (next && !icon) setCard(true)
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={request.title}
      maxWidth={460}
      footer={
        <>
          {request.onDelete && (
            <Button
              variant="danger"
              className="rn-look__delete"
              onClick={() => {
                onClose()
                request.onDelete?.()
              }}
            >
              Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="rn-look-form" variant="primary" disabled={!name.trim()}>
            {request.action}
          </Button>
        </>
      }
    >
      <form
        id="rn-look-form"
        className="rn-form-grid"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          request.onSave(name.trim(), { icon, color, card: isFolder && card })
          onClose()
        }}
      >
        <div className="rn-look__preview" inert>
          {isFolder && !card ? (
            <div className="rn-look__row" data-color={color ?? undefined}>
              <span className="rn-tree__folder-icon">
                <Icon name={icon ?? 'folder'} size={14} />
              </span>
              {name.trim() || 'New folder'}
            </div>
          ) : (
            <WorkspaceIdentity spaceId="preview" name={name.trim() || (isFolder ? 'New folder' : 'New space')} subtitle="Preview" active={!isFolder} look={{ icon, color }} className={isFolder ? 'rn-space-banner--folder' : ''} />
          )}
        </div>

        <label className="rn-field">
          <span>Name</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} className="rn-input" />
        </label>

        <div className="rn-field" role="group" aria-label="Icon">
          <span>Icon</span>
          <div className="rn-look__icons">
            <button type="button" className="rn-look__icon" aria-pressed={icon === null} aria-label="No icon" title="No icon" onClick={() => pickIcon(null)}>
              <Icon name={isFolder ? 'folder' : 'close'} size={17} />
            </button>
            {LOOKS.map((look) => (
              <button key={look.icon} type="button" className="rn-look__icon" aria-pressed={icon === look.icon} aria-label={look.label} title={look.label} onClick={() => pickIcon(look)}>
                <Icon name={look.icon} size={17} />
              </button>
            ))}
          </div>
        </div>

        <div className="rn-field" role="group" aria-label="Color">
          <span>Color</span>
          <div className="rn-look__colors">
            <button
              type="button"
              className="rn-look__color is-none"
              aria-pressed={color === null}
              aria-label="No color"
              title="No color"
              onClick={() => {
                setColor(null)
                setOwnColor(false)
              }}
            />
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className="rn-look__color"
                data-color={c}
                aria-pressed={color === c}
                aria-label={c}
                title={c[0].toUpperCase() + c.slice(1)}
                onClick={() => {
                  setColor(c)
                  setOwnColor(true)
                }}
              />
            ))}
          </div>
        </div>

        {isFolder && (
          <label className="rn-look__card">
            <input type="checkbox" checked={card} onChange={(e) => setCard(e.target.checked)} />
            <span>Show as a card, like a space</span>
          </label>
        )}
      </form>
    </Dialog>
  )
}

export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest; onClose: () => void }) {
  return (
    <Dialog
      open
      onClose={onClose}
      title={request.title}
      maxWidth={420}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              request.onConfirm()
              onClose()
            }}
          >
            {request.action}
          </Button>
        </>
      }
    >
      <p>{request.detail}</p>
    </Dialog>
  )
}
