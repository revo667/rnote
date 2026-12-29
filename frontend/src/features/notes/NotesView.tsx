import { useCallback, useMemo, useState, type CSSProperties } from 'react'
import type {
  FolderNode,
  NoteDocument,
  Space,
  TaskItem,
  ViewState,
} from '../../design/types'
import { useVisuals } from '../../components/layout/AppShell'
import { Button } from '../../components/primitives/Button'
import { EmptyState } from '../../components/primitives/EmptyState'
import { titleKey } from '../../domain/text'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '../../components/primitives/Menu'
import { MarkdownEditor, type EditorDisplayMode } from '../editor/MarkdownEditor'

const MODES: { id: EditorDisplayMode; label: string }[] = [
  { id: 'live', label: 'Live editor' },
  { id: 'source', label: 'Markdown source' },
  { id: 'reading', label: 'Reading view' },
]

export interface NotesViewProps {
  state?: ViewState
  notes?: NoteDocument[]
  spaces?: Space[]
  folders?: FolderNode[]
  tasks?: TaskItem[]
  activeNoteId?: string | null
  activeTagFilter?: string | null
  editorMaxWidth?: 680 | 720 | 780
  editorFontSize?: number
  onSelectNote?: (noteId: string) => void
  onCreateNote?: (title?: string) => void
  onChangeTitle?: (noteId: string, nextTitle: string) => void
  onChangeContent?: (noteId: string, nextContent: string) => void
  onTogglePin?: (noteId: string) => void
  onMoveToTrash?: (noteId: string) => void
  onRestoreFromTrash?: (noteId: string) => void
  onDeleteForever?: (noteId: string) => void
  onMoveNote?: (noteId: string, spaceId: string, folderId: string | null) => void
  onOpenAttachment?: (attachmentId: string) => void
  onOpenUrl?: (url: string) => void
  onAttach?: (noteId: string, file: File) => Promise<string | null>
  imageUrl?: (attachmentId: string) => Promise<string>
  onAddTag?: (noteId: string, tag: string) => void
  onRemoveTag?: (noteId: string, tag: string) => void
  onFilterByTag?: (tag: string | null) => void
  onToggleTask?: (taskId: string) => void
  onOpenImport?: () => void
  onExportMarkdown?: (noteId: string) => void
  onLinkUnlinkedMention?: (noteId: string, sourceNoteId: string) => void
  onAskAI?: (noteId: string) => void
  onRetry?: () => void
}

export function NotesView({
  state = 'ready',
  notes = [],
  spaces = [],
  folders = [],
  tasks = [],
  activeNoteId,
  activeTagFilter = null,
  editorMaxWidth = 720,
  editorFontSize = 16,
  onSelectNote,
  onCreateNote,
  onChangeTitle,
  onChangeContent,
  onTogglePin,
  onMoveToTrash,
  onRestoreFromTrash,
  onDeleteForever,
  onMoveNote,
  onOpenAttachment,
  onOpenUrl,
  onAttach,
  imageUrl,
  onAddTag,
  onRemoveTag,
  onFilterByTag,
  onToggleTask,
  onOpenImport,
  onExportMarkdown,
  onLinkUnlinkedMention,
  onAskAI,
  onRetry,
}: NotesViewProps) {
  const { Artwork, Icon } = useVisuals()
  const [selectedTag, setSelectedTag] = useState<string | null>(activeTagFilter)
  const [backlinksOpen, setBacklinksOpen] = useState(false)
  const [chosenMode, setMode] = useState<EditorDisplayMode>('live')
  const [moving, setMoving] = useState(false)
  // The menu moves focus whenever this changes, so it has to stay the same function
  const resetMenu = useCallback(() => setMoving(false), [])

  const effectiveTag = activeTagFilter ?? selectedTag

  const liveNotes = useMemo(
    () =>
      notes.filter(
        (n) => !n.trashed && (!effectiveTag || n.tags.includes(effectiveTag)),
      ),
    [effectiveTag, notes],
  )

  const activeNote = useMemo(() => {
    if (activeNoteId) {
      const exact = notes.find((n) => n.id === activeNoteId)
      if (exact) return exact
    }
    return liveNotes[0] ?? null
  }, [activeNoteId, liveNotes, notes])

  if (state !== 'ready') {
    return (
      <div className="rn-page">
        <EmptyState
          mode={state}
          indexTag={
            state === 'error'
              ? '// MARKDOWN STORAGE ERROR'
              : state === 'loading'
                ? '// OPENING DOCUMENT'
                : '// NO NOTES IN VAULT'
          }
          title={
            state === 'error'
              ? 'Unable to read note document'
              : 'Your knowledge graph begins with one note'
          }
          description={
            state === 'error'
              ? 'The SQLite document row or attachment directory could not be read.'
              : 'Create a new Markdown note or bring your notes from another app.'
          }
          artwork={<Artwork variant="empty" />}
          primaryAction={
            state === 'error' ? (
              <Button variant="primary" onClick={onRetry}>
                Retry
              </Button>
            ) : (
              <Button
                variant="primary"
                leadingIcon={<Icon name="plus" size={14} />}
                shortcut={['⌘', 'N']}
                onClick={() => onCreateNote?.()}
              >
                New note
              </Button>
            )
          }
          secondaryAction={
            state === 'empty' ? (
              <Button
                variant="outline"
                leadingIcon={<Icon name="upload" size={14} />}
                onClick={onOpenImport}
              >
                Import notes
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  if (!activeNote) {
    return (
      <div className="rn-page">
        <EmptyState
          mode="empty"
          indexTag="// NO MATCHING NOTE"
          title={
            effectiveTag
              ? `No notes tagged #${effectiveTag}`
              : 'Select or create a note'
          }
          description="Choose a note from the Explorer tree, clear the tag filter, or start a fresh document."
          artwork={<Artwork variant="empty" />}
          primaryAction={
            effectiveTag ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setSelectedTag(null)
                  onFilterByTag?.(null)
                }}
              >
                Clear #{effectiveTag} filter
              </Button>
            ) : (
              <Button
                variant="primary"
                leadingIcon={<Icon name="plus" size={14} />}
                onClick={() => onCreateNote?.()}
              >
                Create note
              </Button>
            )
          }
        />
      </div>
    )
  }

  const linkedMentions = activeNote.backlinks.filter((b) => b.linked)
  const unlinkedMentions = activeNote.backlinks.filter((b) => !b.linked)
  const noteTasks = tasks.filter(
    (t) =>
      t.linkedNoteId === activeNote.id,
  )

  const connections = [
    linkedMentions.length && `${linkedMentions.length} linked`,
    unlinkedMentions.length && `${unlinkedMentions.length} unlinked`,
    noteTasks.length && `${noteTasks.length} ${noteTasks.length === 1 ? 'task' : 'tasks'}`,
  ].filter(Boolean)
  const mode = activeNote.trashed ? 'reading' : chosenMode

  const handleSelectTag = (tag: string) => {
    const next = effectiveTag === tag ? null : tag
    setSelectedTag(next)
    onFilterByTag?.(next)
  }

  const handleWikiNavigation = (title: string) => {
    const key = titleKey(title)
    const found = notes.find((n) => !n.trashed && titleKey(n.title) === key)
    if (found) onSelectNote?.(found.id)
    else onCreateNote?.(title)
  }

  return (
    <div className="rn-page rn-notes-view" style={{ '--editor-measure': `${editorMaxWidth}px` } as CSSProperties}>
      {/* Trashed Note Banner */}
      {activeNote.trashed && (
        <div className="rn-banner rn-banner--warn" role="status">
          <span>This note is in Trash and read-only.</span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onRestoreFromTrash?.(activeNote.id)}
          >
            Restore note
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => onDeleteForever?.(activeNote.id)}
          >
            Delete forever
          </Button>
        </div>
      )}

      {/* Active Tag Filter Strip */}
      {effectiveTag && (
        <div className="rn-notes-view__tag-filter">
          <span className="rn-eyebrow">// FILTERED BY TAG: #{effectiveTag}</span>
          <div className="rn-notes-view__tag-matches">
            {liveNotes.map((n) => (
              <button
                key={n.id}
                type="button"
                className={`rn-pill-toggle ${n.id === activeNote.id ? 'is-active' : ''}`.trim()}
                onClick={() => onSelectNote?.(n.id)}
              >
                {n.title}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="rn-link-btn"
            onClick={() => {
              setSelectedTag(null)
              onFilterByTag?.(null)
            }}
          >
            Clear filter
          </button>
        </div>
      )}

      {/* Document Meta Header */}
      <header className="rn-notes-view__topbar">
        <div className="rn-notes-view__actions">
          {mode !== 'live' && !activeNote.trashed && (
            <button type="button" className="rn-notes-view__mode" title="Back to the live editor" onClick={() => setMode('live')}>
              {mode === 'reading' ? 'Reading' : 'Markdown'} <Icon name="close" size={11} />
            </button>
          )}
          {activeNote.pinned && (
            <span className="rn-notes-view__pinned" role="img" aria-label="Pinned" title="Pinned">
              <Icon name="pin" size={13} />
            </span>
          )}
          <Menu
            label="Note options"
            align="end"
            width={220}
            triggerClassName="rn-icon-btn rn-icon-btn--sm rn-icon-btn--ghost"
            trigger={<Icon name="more" size={16} />}
            onOpenChange={resetMenu}
          >
            {(close) => {
              const item = (title: string, icon: string, run: () => void, danger = false) => (
                <MenuItem
                  title={title}
                  icon={<Icon name={icon} size={14} />}
                  danger={danger}
                  onSelect={() => {
                    close()
                    run()
                  }}
                />
              )
              if (moving)
                return (
                  <div className="rn-notes-view__places">
                    <MenuItem autoFocus title="Back" icon={<Icon name="chevron-left" size={14} />} onSelect={() => setMoving(false)} />
                    {spaces.map((space) => (
                      <div key={space.id}>
                        <MenuLabel>{space.name}</MenuLabel>
                        {[null, ...folders.filter((f) => f.spaceId === space.id)].map((folder) => (
                          <MenuItem
                            key={folder?.id ?? ''}
                            title={folder?.name ?? 'No folder'}
                            selected={activeNote.spaceId === space.id && activeNote.folderId === (folder?.id ?? null)}
                            onSelect={() => {
                              close()
                              onMoveNote?.(activeNote.id, space.id, folder?.id ?? null)
                            }}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                )
              return (
                <>
                  {!activeNote.trashed && (
                    <>
                      {MODES.map(({ id, label }) => (
                        <MenuItem
                          key={id}
                          title={label}
                          selected={mode === id}
                          onSelect={() => {
                            close()
                            setMode(id)
                          }}
                        />
                      ))}
                      <MenuSeparator />
                      {item(activeNote.pinned ? 'Unpin' : 'Pin', 'pin', () => onTogglePin?.(activeNote.id))}
                      <MenuItem title="Move to…" icon={<Icon name="folder" size={14} />} onSelect={() => setMoving(true)} />
                    </>
                  )}
                  {item('Export as Markdown', 'download', () => onExportMarkdown?.(activeNote.id))}
                  {!activeNote.trashed && item('Move to Trash', 'trash', () => onMoveToTrash?.(activeNote.id), true)}
                  <MenuSeparator />
                  <MenuLabel>
                    {activeNote.wordCount} {activeNote.wordCount === 1 ? 'word' : 'words'} · {activeNote.readingMinutes} min read
                  </MenuLabel>
                </>
              )
            }}
          </Menu>
        </div>
      </header>

      {/* Main Writing Surface */}
      <MarkdownEditor
        key={activeNote.id}
        note={activeNote}
        allNotes={notes}
        mode={mode}
        maxWidth={editorMaxWidth}
        fontSize={editorFontSize}
        readOnly={activeNote.trashed}
        onChangeTitle={onChangeTitle}
        onChangeContent={onChangeContent}
        onAddTag={onAddTag}
        onRemoveTag={onRemoveTag}
        onSelectTag={handleSelectTag}
        onOpenWikiLink={handleWikiNavigation}
        onOpenUrl={onOpenUrl}
        onAttach={onAttach}
        onAskAI={onAskAI && (() => onAskAI(activeNote.id))}
        imageUrl={imageUrl}
      />

      {/* Attachments Strip */}
      {activeNote.attachments && activeNote.attachments.length > 0 && (
        <section
          className="rn-notes-view__drawer"
            aria-label="Attachments"
        >
          <div className="rn-notes-view__drawer-head">
            <span className="rn-eyebrow">
              // ATTACHMENTS ({activeNote.attachments.length})
            </span>
          </div>
          <div className="rn-attachments">
            {activeNote.attachments.map((att) => (
              <div key={att.id} className="rn-attachment-item">
                <Icon name="file" size={14} />
                <button
                  type="button"
                  className="rn-link-btn rn-attachment-item__name"
                  title="Show in Finder"
                  onClick={() => onOpenAttachment?.(att.id)}
                >
                  {att.name}
                </button>
                <span className="rn-mono-note">{att.sizeLabel}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Bidirectional Backlinks & Unified Tasks Footer */}
      {connections.length > 0 && (
        <section
          className="rn-notes-view__drawer"
          aria-label="Backlinks and linked tasks"
        >
          <div className="rn-notes-view__drawer-head">
            <button
              type="button"
              className="rn-notes-view__drawer-toggle"
              aria-expanded={backlinksOpen}
              onClick={() => setBacklinksOpen((v) => !v)}
            >
              <Icon
                name={backlinksOpen ? 'chevron-down' : 'chevron-right'}
                size={12}
              />
              <span>{connections.join(' · ')}</span>
            </button>
          </div>

          {backlinksOpen && (
            <div className="rn-backlinks">
              {linkedMentions.map((item) => (
                <button
                  key={`${item.sourceNoteId}-linked`}
                  type="button"
                  className="rn-backlink-row"
                  onClick={() => onSelectNote?.(item.sourceNoteId)}
                >
                  <div className="rn-backlink-row__top">
                    <strong>{item.sourceTitle}</strong>
                    <span className="rn-mono-note">
                      {item.spaceName} · {item.updatedLabel}
                    </span>
                  </div>
                  <p className="rn-backlink-row__excerpt">{item.excerpt}</p>
                </button>
              ))}

              {unlinkedMentions.map((item) => (
                <div
                  key={`${item.sourceNoteId}-unlinked`}
                  className="rn-backlink-row rn-backlink-row--unlinked"
                >
                  <div className="rn-backlink-row__top">
                    <button
                      type="button"
                      className="rn-link-btn"
                      onClick={() => onSelectNote?.(item.sourceNoteId)}
                    >
                      {item.sourceTitle}
                    </button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        onLinkUnlinkedMention?.(activeNote.id, item.sourceNoteId)
                      }
                    >
                      Link [[mention]]
                    </Button>
                  </div>
                  <p className="rn-backlink-row__excerpt">{item.excerpt}</p>
                </div>
              ))}

              {noteTasks.length > 0 && (
                <div className="rn-backlinks__tasks">
                  <span className="rn-eyebrow">// SHARED TASK RECORDS IN THIS NOTE</span>
                  {noteTasks.map((task) => (
                    <div
                      key={task.id}
                      className={`rn-task-row ${task.completed ? 'is-completed' : ''}`.trim()}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={task.completed}
                        aria-label={`Toggle "${task.title}"`}
                        className={`rn-checkbox ${task.completed ? 'is-checked' : ''}`.trim()}
                        onClick={() => onToggleTask?.(task.id)}
                      >
                        {task.completed && <Icon name="check" size={11} />}
                      </button>
                      <span className="rn-task-row__title">{task.title}</span>
                      {task.dueLabel && (
                        <span className="rn-mono-note">{task.dueLabel}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
