import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { matchesQuery } from '../../domain/text'
import type { FolderNode, NoteDocument, Space } from '../../design/types'
import { useVisuals } from '../layout/AppShell'
import { IconButton } from '../primitives/IconButton'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '../primitives/Menu'
import { AddMenu } from './AddMenu'
import { NoteTree } from './NoteTree'
import { keyOf, pickedItems, placeBeside, siblingsIn, type TreeItem, type TreePlace } from '../../domain/tree'
import { useTreeDrag } from './useTreeDrag'

export interface ExplorerProps {
  spaces: Space[]
  activeSpaceId: string
  onSelectSpace: (spaceId: string) => void
  folders: FolderNode[]
  notes: NoteDocument[]
  activeNoteId: string | null
  onSelectNote: (noteId: string) => void
  onCreateNote: (spaceId: string, folderId: string | null) => void
  onTogglePin: (noteId: string) => void
  onMoveToTrash: (noteId: string) => void
  onRestoreFromTrash: (noteId: string) => void
  onDeleteForever: (noteId: string) => void
  onCreateFolder: (spaceId: string, folderId: string | null) => void
  onCustomizeFolder: (folderId: string) => void
  onDeleteFolder: (folderId: string) => void
  onMoveItems: (items: TreeItem[], to: TreePlace) => void
  /** `order` holds the items and their new neighbours */
  onArrange: (items: TreeItem[], to: TreePlace, order: TreeItem[]) => void
  /** Ids of closed spaces and folders, and the closed parts of the list. Kept between starts. */
  closed: Record<string, boolean>
  onClosedChange: (closed: Record<string, boolean>) => void
  onCreateSpace: () => void
  onCustomizeSpace: (spaceId: string) => void
}

// A filter shows what it finds, also in closed folders
const EVERYTHING_OPEN: Record<string, boolean> = {}
const NOTHING_PICKED: ReadonlySet<string> = new Set()

export function Explorer({
  spaces,
  activeSpaceId,
  onSelectSpace,
  folders,
  notes,
  activeNoteId,
  onSelectNote,
  onCreateNote,
  onTogglePin,
  onMoveToTrash,
  onRestoreFromTrash,
  onDeleteForever,
  onCreateFolder,
  onCustomizeFolder,
  onDeleteFolder,
  onMoveItems,
  onArrange,
  closed,
  onClosedChange,
  onCreateSpace,
  onCustomizeSpace,
}: ExplorerProps) {
  const { Icon, WorkspaceIdentity } = useVisuals()
  const toggle = (key: string) => onClosedChange({ ...closed, [key]: !closed[key] })
  /** Opens the place first, so what is new can be seen */
  const add = (create: (spaceId: string, folderId: string | null) => void, spaceId: string, folderId: string | null) => {
    const home = folderId ?? spaceId
    if (closed[home]) toggle(home)
    onSelectSpace(spaceId)
    create(spaceId, folderId)
  }
  const [pinnedOpen, spacesOpen, trashOpen] = [!closed.pinned, !closed.spaces, !closed.trash]
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterQuery, setFilterQuery] = useState('')

  const activeSpace = spaces.find((s) => s.id === activeSpaceId) ?? spaces[0]

  const filteredNotes = useMemo(() => {
    if (!filterQuery.trim()) return notes
    return notes.filter(
      (n) =>
        matchesQuery(n.title, filterQuery) ||
        n.tags.some((t) => matchesQuery(t, filterQuery)),
    )
  }, [filterQuery, notes])

  const pinnedNotes = useMemo(
    () => filteredNotes.filter((n) => n.pinned && !n.trashed),
    [filteredNotes],
  )

  const trashedNotes = useMemo(
    () => notes.filter((n) => n.trashed),
    [notes],
  )

  /* Option-click picks several folders and notes, dragging one of them moves them all */
  const [picked, setPicked] = useState(NOTHING_PICKED)
  useEffect(() => {
    if (!picked.size) return
    const press = (e: PointerEvent) => {
      const at = e.target as HTMLElement
      // Scrolling to the new place keeps them
      if (!e.altKey && !at.closest('[data-picked]') && !at.matches('.rn-explorer__scroll')) setPicked(NOTHING_PICKED)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPicked(NOTHING_PICKED)
    }
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('keydown', key)
    }
  }, [picked])
  const pick = (e: MouseEvent) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-drag]')
    if (!e.altKey || !row) {
      if (picked.size) setPicked(NOTHING_PICKED)
      return
    }
    e.preventDefault()
    e.stopPropagation()
    const next = new Set(picked)
    if (!next.delete(row.dataset.drag!)) next.add(row.dataset.drag!)
    setPicked(next)
  }
  const together = (item: TreeItem) =>
    picked.has(keyOf(item)) ? pickedItems(spaces.map((s) => s.id), folders, notes, picked) : [item]

  /** The place inside a space or a folder */
  const inside = (home: TreeItem): TreePlace | null => {
    if (home.kind === 'space') return { spaceId: home.id, folderId: null }
    const folder = folders.find((f) => f.id === home.id)
    return folder ? { spaceId: folder.spaceId, folderId: folder.id } : null
  }
  /** The place an item is in */
  const around = (item: TreeItem): TreePlace | null => {
    const folder = folders.find((f) => f.id === item.id)
    const note = folder ? undefined : notes.find((n) => n.id === item.id)
    const [spaceId, parent] = folder ? [folder.spaceId, folder.parentId] : note ? [note.spaceId, note.folderId] : []
    return spaceId ? { spaceId, folderId: folders.some((f) => f.id === parent && f.spaceId === spaceId) ? parent! : null } : null
  }
  const startDrag = useTreeDrag({
    countOf: (item) => together(item).length,
    canDrop: (item, { side, target }) => {
      const items = together(item)
      const moves = (id: string | null) => items.some((x) => x.id === id)
      const to = side === 'into' ? inside(target) : around(target)
      if (!to || moves(target.id)) return false
      // Not into itself or a folder inside it
      for (let id = to.folderId; id; id = folders.find((f) => f.id === id)?.parentId ?? null) if (moves(id)) return false
      const elsewhere = (from: TreePlace | null) => from && (from.spaceId !== to.spaceId || from.folderId !== to.folderId)
      return side !== 'into' || items.some((x) => elsewhere(around(x)))
    },
    onDrop: (item, { side, target }) => {
      const to = side === 'into' ? inside(target) : around(target)
      if (!to) return
      const items = together(item)
      if (side === 'into') onMoveItems(items, to)
      else onArrange(items, to, placeBeside(siblingsIn(folders, notes, to), items, target, side))
      setPicked(NOTHING_PICKED)
    },
    onLinger: (home) => {
      if (closed[home.id]) toggle(home.id)
    },
  })

  return (
    <div className="rn-explorer">
      <div className="rn-explorer__header">
        <Menu
          label="Switch active workspace"
          triggerClassName="rn-explorer__space-switcher"
          width={220}
          trigger={
            <div className="rn-explorer__title-row">
              <span className="rn-explorer__space-title">{activeSpace?.name ?? 'Personal'}</span>
              <Icon name="chevron-down" size={13} />
            </div>
          }
        >
          {(close) => (
            <>
              <MenuLabel>Workspaces</MenuLabel>
              {spaces.map((space) => (
                <MenuItem
                  key={space.id}
                  title={space.name}
                  description={`${space.noteCount} notes · Local SQLite`}
                  selected={space.id === activeSpaceId}
                  onSelect={() => {
                    onSelectSpace(space.id)
                    close()
                  }}
                />
              ))}
              <MenuSeparator />
              <MenuItem
                title="Customize current space"
                onSelect={() => {
                  close()
                  onCustomizeSpace(activeSpaceId)
                }}
              />
              <MenuItem
                title="New space"
                onSelect={() => {
                  close()
                  onCreateSpace()
                }}
              />
            </>
          )}
        </Menu>

        <IconButton
          size="md"
          variant="surface"
          label={filterOpen ? 'Close quick filter' : 'Filter explorer notes'}
          active={filterOpen}
          onClick={() => {
            setFilterOpen((v) => !v)
            if (filterOpen) setFilterQuery('')
          }}
        >
          <Icon name="search" size={14} />
        </IconButton>

        <AddMenu
          label="New note or folder"
          triggerClassName="rn-icon-btn rn-icon-btn--md rn-icon-btn--surface"
          trigger={<Icon name="plus" size={14} />}
          shortcut={['⌘', 'N']}
          onNote={() => onCreateNote(activeSpaceId, null)}
          onFolder={() => onCreateFolder(activeSpaceId, null)}
        />
      </div>

      {filterOpen && (
        <div className="rn-explorer__filter">
          <input
            type="search"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter notes or #tags…"
            aria-label="Filter explorer notes"
            className="rn-input rn-input--sm"
            autoFocus
          />
        </div>
      )}

      <div className="rn-explorer__scroll">
        {pinnedNotes.length > 0 && (
          <section className="rn-explorer__section" aria-label="Pinned notes">
            <div className="rn-explorer__section-head">
              <button
                type="button"
                className="rn-explorer__section-toggle"
                aria-expanded={pinnedOpen}
                onClick={() => toggle('pinned')}
              >
                <span>Pinned</span>
                <Icon name={pinnedOpen ? 'chevron-down' : 'chevron-right'} size={12} />
              </button>
              <span className="rn-explorer__section-meta">{pinnedNotes.length}</span>
            </div>

            {pinnedOpen && (
              <div className="rn-explorer__pinned-list">
                {pinnedNotes.map((note) => {
                  const isActive = note.id === activeNoteId
                  return (
                    <div
                      key={note.id}
                      className={`rn-explorer__pinned-row ${isActive ? 'is-active' : ''}`.trim()}
                    >
                      <button
                        type="button"
                        className="rn-explorer__pinned-main"
                        onClick={() => onSelectNote(note.id)}
                      >
                        <span className="rn-tree__dot" aria-hidden="true" />
                        <span className="rn-tree__label">{note.title}</span>
                      </button>
                      <button
                        type="button"
                        className="rn-tree__quick-btn is-pinned"
                        aria-label={`Unpin ${note.title}`}
                        title="Unpin"
                        onClick={() => onTogglePin(note.id)}
                      >
                        <Icon name="pin" size={11} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* Spaces Section with Cobalt / Brushed Slate WorkspaceIdentity Banners */}
        <section className="rn-explorer__section" aria-label="Spaces">
          <div className="rn-explorer__section-head">
            <button
              type="button"
              className="rn-explorer__section-toggle"
              aria-expanded={spacesOpen}
              onClick={() => toggle('spaces')}
            >
              <span>Spaces</span>
              <Icon name={spacesOpen ? 'chevron-down' : 'chevron-right'} size={12} />
            </button>
          </div>

          {spacesOpen && (
            <div className="rn-explorer__spaces" onPointerDown={startDrag} onClickCapture={pick}>
              {spaces.map((space) => {
                const isSpaceActive = space.id === activeSpaceId
                const isCollapsed = !filterQuery.trim() && Boolean(closed[space.id])
                const liveCount = filteredNotes.filter(
                  (n) => n.spaceId === space.id && !n.trashed,
                ).length

                return (
                  <div key={space.id} className="rn-explorer__space-block" data-drop={`space:${space.id}`}>
                    <div className="rn-explorer__space-home" data-home={`space:${space.id}`}>
                      <WorkspaceIdentity
                        spaceId={space.id}
                        name={space.name}
                        subtitle={`${liveCount} ${liveCount === 1 ? 'note' : 'notes'}`}
                        active={isSpaceActive}
                        pattern={space.pattern}
                        look={space}
                        collapsed={isCollapsed}
                        onSelect={() => {
                          onSelectSpace(space.id)
                          if (isCollapsed) toggle(space.id)
                        }}
                        actions={
                          <>
                            <button
                              type="button"
                              className="rn-space-action rn-space-action--quiet"
                              aria-label={`Customize ${space.name}`}
                              title="Name, icon and color"
                              onClick={() => onCustomizeSpace(space.id)}
                            >
                              <Icon name="more" size={13} />
                            </button>
                            <AddMenu
                              label={`Add to ${space.name}`}
                              triggerClassName="rn-space-action"
                              trigger={<Icon name="plus" size={13} />}
                              onNote={() => add(onCreateNote, space.id, null)}
                              onFolder={() => add(onCreateFolder, space.id, null)}
                            />
                            <button
                              type="button"
                              className="rn-space-action"
                              aria-label={
                                isCollapsed
                                  ? `Expand ${space.name}`
                                  : `Collapse ${space.name}`
                              }
                              aria-expanded={!isCollapsed}
                              onClick={(e) => {
                                e.stopPropagation()
                                toggle(space.id)
                              }}
                            >
                              <Icon
                                name={isCollapsed ? 'chevron-down' : 'chevron-up'}
                                size={12}
                              />
                            </button>
                          </>
                        }
                      />
                    </div>

                    {!isCollapsed && (
                      <NoteTree
                        closed={filterQuery.trim() ? EVERYTHING_OPEN : closed}
                        picked={picked}
                        onToggleFolder={toggle}
                        spaceId={space.id}
                        folders={folders}
                        notes={filteredNotes}
                        activeNoteId={activeNoteId}
                        onSelectNote={(noteId) => {
                          onSelectSpace(space.id)
                          onSelectNote(noteId)
                        }}
                        onCreateNote={(...to) => add(onCreateNote, ...to)}
                        onCreateFolder={(...to) => add(onCreateFolder, ...to)}
                        onCustomizeFolder={onCustomizeFolder}
                        onDeleteFolder={onDeleteFolder}
                        onTogglePin={onTogglePin}
                        onMoveToTrash={onMoveToTrash}
                      />
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* Trash Drawer */}
        <section className="rn-explorer__section rn-explorer__section--trash" aria-label="Trash">
          <div className="rn-explorer__section-head">
            <button
              type="button"
              className="rn-explorer__section-toggle"
              aria-expanded={trashOpen}
              onClick={() => toggle('trash')}
            >
              <Icon name="trash" size={12} />
              <span>Trash</span>
              <Icon name={trashOpen ? 'chevron-down' : 'chevron-right'} size={12} />
            </button>
            <span className="rn-explorer__section-meta">{trashedNotes.length}</span>
          </div>

          {trashOpen && (
            <div className="rn-explorer__trash-list">
              {trashedNotes.map((note) => (
                <div key={note.id} className="rn-explorer__trash-row">
                  <span className="rn-tree__label" title={note.title}>
                    {note.title}
                  </span>
                  <button
                    type="button"
                    className="rn-link-btn"
                    onClick={() => onRestoreFromTrash(note.id)}
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    className="rn-link-btn"
                    aria-label={`Delete ${note.title} forever`}
                    onClick={() => onDeleteForever(note.id)}
                  >
                    Delete
                  </button>
                </div>
              ))}
              {trashedNotes.length === 0 && (
                <p className="rn-explorer__empty-hint">Trash is empty.</p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
