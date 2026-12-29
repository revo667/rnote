import { useMemo, useRef, type CSSProperties, type KeyboardEvent } from 'react'
import type { FolderNode, NoteDocument } from '../../design/types'
import { colorOf, iconOf } from '../../domain/looks'
import { siblingsIn } from '../../domain/tree'
import { useVisuals } from '../layout/AppShell'
import { Menu, MenuItem } from '../primitives/Menu'
import { AddMenu } from './AddMenu'

export interface NoteTreeProps {
  spaceId: string
  folders: FolderNode[]
  notes: NoteDocument[]
  activeNoteId: string | null
  closed: Record<string, boolean>
  /** `kind:id` of the rows that are picked to be moved together */
  picked: ReadonlySet<string>
  onToggleFolder: (folderId: string) => void
  onSelectNote: (noteId: string) => void
  onCreateNote: (spaceId: string, folderId: string | null) => void
  onCreateFolder: (spaceId: string, folderId: string | null) => void
  onCustomizeFolder?: (folderId: string) => void
  onDeleteFolder?: (folderId: string) => void
  onTogglePin?: (noteId: string) => void
  onMoveToTrash?: (noteId: string) => void
}

interface VisibleTreeRow {
  key: string
  kind: 'folder' | 'note'
  id: string
  depth: number
  folder?: FolderNode
  note?: NoteDocument
  expanded?: boolean
}

export function NoteTree({
  spaceId,
  folders,
  notes,
  activeNoteId,
  closed,
  picked,
  onToggleFolder: toggleFolder,
  onSelectNote,
  onCreateNote,
  onCreateFolder,
  onCustomizeFolder,
  onDeleteFolder,
  onTogglePin,
  onMoveToTrash,
}: NoteTreeProps) {
  const { Icon, WorkspaceIdentity } = useVisuals()
  const treeRef = useRef<HTMLDivElement>(null)

  const spaceFolders = useMemo(() => folders.filter((f) => f.spaceId === spaceId), [folders, spaceId])
  const spaceNotes = useMemo(() => notes.filter((n) => n.spaceId === spaceId && !n.trashed), [notes, spaceId])

  const rows = useMemo<VisibleTreeRow[]>(() => {
    const result: VisibleTreeRow[] = []

    const add = (folderId: string | null, depth: number) => {
      for (const item of siblingsIn(spaceFolders, spaceNotes, { spaceId, folderId })) {
        if (item.kind === 'note') {
          result.push({ key: `note-${item.id}`, kind: 'note', id: item.id, depth, note: item.note })
          continue
        }
        const expanded = !closed[item.id]
        result.push({ key: `folder-${item.id}`, kind: 'folder', id: item.id, depth, folder: item.folder, expanded })
        if (expanded) add(item.id, depth + 1)
      }
    }
    add(null, 1)

    return result
  }, [closed, spaceFolders, spaceId, spaceNotes])

  /** Notes of each folder, with those in its subfolders */
  const counts = useMemo(() => {
    const parents = new Map(spaceFolders.map((f) => [f.id, f.parentId]))
    const found = new Map<string, number>()
    for (const note of spaceNotes) for (let id = note.folderId; id; id = parents.get(id) ?? null) found.set(id, (found.get(id) ?? 0) + 1)
    return found
  }, [spaceFolders, spaceNotes])

  const handleTreeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [
      ...(treeRef.current?.querySelectorAll<HTMLElement>('[data-tree-focus="true"]') ?? []),
    ]
    const currentIndex = items.indexOf(document.activeElement as HTMLElement)
    if (currentIndex === -1) return

    const currentRow = rows[currentIndex]
    if (!currentRow) return

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items[Math.min(items.length - 1, currentIndex + 1)]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      items[Math.max(0, currentIndex - 1)]?.focus()
    } else if (event.key === 'ArrowRight' && currentRow.kind === 'folder') {
      event.preventDefault()
      if (!currentRow.expanded) {
        toggleFolder(currentRow.id)
      } else {
        items[currentIndex + 1]?.focus()
      }
    } else if (event.key === 'ArrowLeft' && currentRow.kind === 'folder') {
      event.preventDefault()
      if (currentRow.expanded) {
        toggleFolder(currentRow.id)
      }
    }
  }

  if (rows.length === 0) {
    return (
      <div className="rn-tree-empty">
        <span>No notes in this space yet.</span>
        <button
          type="button"
          className="rn-link-btn"
          onClick={() => onCreateNote(spaceId, null)}
        >
          + Create note
        </button>
      </div>
    )
  }

  return (
    <div
      ref={treeRef}
      role="tree"
      aria-multiselectable="true"
      aria-label="Notes hierarchy"
      className="rn-tree"
      onKeyDown={handleTreeKeyDown}
    >
      {rows.map((row) => {
        if (row.kind === 'folder' && row.folder) {
          const folder = row.folder
          const folderNotesCount = counts.get(folder.id) ?? 0
          if (folder.card) {
            return (
              <div
                key={row.key}
                role="treeitem"
                aria-level={row.depth}
                aria-expanded={row.expanded}
                className="rn-tree__card"
                data-drag={`folder:${folder.id}`}
                data-picked={picked.has(`folder:${folder.id}`) || undefined}
                aria-selected={picked.has(`folder:${folder.id}`)}
                data-home={`folder:${folder.id}`}
                data-name={folder.name}
                style={{ '--depth': row.depth } as CSSProperties}
              >
                <WorkspaceIdentity
                  spaceId={folder.id}
                  name={folder.name}
                  subtitle={`${folderNotesCount} ${folderNotesCount === 1 ? 'note' : 'notes'}`}
                  look={folder}
                  inTree
                  collapsed={!row.expanded}
                  className="rn-space-banner--folder"
                  onSelect={() => toggleFolder(folder.id)}
                  actions={
                    <>
                      {onCustomizeFolder && (
                        <button type="button" className="rn-space-action rn-space-action--quiet" aria-label={`Customize ${folder.name}`} title="Name, icon and color" onClick={() => onCustomizeFolder(folder.id)}>
                          <Icon name="more" size={13} />
                        </button>
                      )}
                      <AddMenu
                        label={`Add to ${folder.name}`}
                        triggerClassName="rn-space-action"
                        trigger={<Icon name="plus" size={13} />}
                        onNote={() => onCreateNote(spaceId, folder.id)}
                        onFolder={() => onCreateFolder(spaceId, folder.id)}
                      />
                      <button type="button" className="rn-space-action" tabIndex={-1} aria-label={`${row.expanded ? 'Collapse' : 'Expand'} ${folder.name}`} onClick={() => toggleFolder(folder.id)}>
                        <Icon name={row.expanded ? 'chevron-up' : 'chevron-down'} size={12} />
                      </button>
                    </>
                  }
                />
              </div>
            )
          }
          return (
            <div
              key={row.key}
              role="treeitem"
              aria-level={row.depth}
              aria-expanded={row.expanded}
              className="rn-tree__row rn-tree__row--folder"
              data-drag={`folder:${folder.id}`}
              data-picked={picked.has(`folder:${folder.id}`) || undefined}
              aria-selected={picked.has(`folder:${folder.id}`)}
              data-home={`folder:${folder.id}`}
              data-name={folder.name}
              style={{ '--depth': row.depth } as CSSProperties}
            >
              <button
                type="button"
                data-tree-focus="true"
                className="rn-tree__main"
                onClick={() => toggleFolder(row.id)}
              >
                <span className="rn-tree__chevron" aria-hidden="true">
                  <Icon
                    name={row.expanded ? 'chevron-down' : 'chevron-right'}
                    size={12}
                  />
                </span>
                <span className="rn-tree__folder-icon" data-color={colorOf(folder) ?? undefined} aria-hidden="true">
                  <Icon name={iconOf(folder) ?? 'folder'} size={13} />
                </span>
                <span className="rn-tree__label">{row.folder.name}</span>
                <span className="rn-tree__count">{folderNotesCount}</span>
              </button>
              <AddMenu
                label={`Add to ${folder.name}`}
                triggerClassName="rn-tree__quick-btn"
                trigger={<Icon name="plus" size={12} />}
                onNote={() => onCreateNote(spaceId, folder.id)}
                onFolder={() => onCreateFolder(spaceId, folder.id)}
              />
              {onCustomizeFolder && onDeleteFolder && (
                <Menu
                  label={`Manage folder ${row.folder.name}`}
                  align="end"
                  width={180}
                  triggerClassName="rn-tree__quick-btn"
                  trigger={<Icon name="more" size={12} />}
                >
                  {(close) => (
                    <>
                      <MenuItem
                        title="Customize folder"
                        description="Name, icon and color"
                        onSelect={() => {
                          close()
                          onCustomizeFolder(row.id)
                        }}
                      />
                      <MenuItem
                        title="Delete folder"
                        description="Its notes stay in the space"
                        danger
                        onSelect={() => {
                          close()
                          onDeleteFolder(row.id)
                        }}
                      />
                    </>
                  )}
                </Menu>
              )}
            </div>
          )
        }

        const note = row.note
        if (!note) return null
        const isActive = note.id === activeNoteId

        return (
          <div
            key={row.key}
            role="treeitem"
            aria-level={row.depth}
            aria-selected={isActive || picked.has(`note:${note.id}`)}
            className={`rn-tree__row rn-tree__row--note ${isActive ? 'is-active' : ''}`.trim()}
            data-drag={`note:${note.id}`}
            data-picked={picked.has(`note:${note.id}`) || undefined}
            data-name={note.title}
            style={{ '--depth': row.depth } as CSSProperties}
            data-active={isActive || undefined}
          >
            <button
              type="button"
              data-tree-focus="true"
              className="rn-tree__main"
              onClick={() => onSelectNote(note.id)}
              title={note.title}
            >
              <span
                className={`rn-tree__dot ${isActive ? 'is-live' : ''}`.trim()}
                aria-hidden="true"
              />
              <span className="rn-tree__label">{note.title}</span>
              <span className="rn-tree__time">{note.updatedLabel}</span>
            </button>

            <div className="rn-tree__hover-actions">
              {onTogglePin && (
                <button
                  type="button"
                  className={`rn-tree__quick-btn ${note.pinned ? 'is-pinned' : ''}`.trim()}
                  aria-label={note.pinned ? `Unpin ${note.title}` : `Pin ${note.title}`}
                  title={note.pinned ? 'Unpin' : 'Pin'}
                  onClick={() => onTogglePin(note.id)}
                >
                  <Icon name="pin" size={11} />
                </button>
              )}
              {onMoveToTrash && (
                <button
                  type="button"
                  className="rn-tree__quick-btn"
                  aria-label={`Move ${note.title} to Trash`}
                  title="Move to Trash"
                  onClick={() => onMoveToTrash(note.id)}
                >
                  <Icon name="trash" size={11} />
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
