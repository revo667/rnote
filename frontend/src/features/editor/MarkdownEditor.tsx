import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { NoteDocument } from '../../design/types'
import { checkLine, matchesQuery, titleKey } from '../../domain/text'
import { useVisuals } from '../../components/layout/AppShell'
import { CodeEditor, type CodeEditorHandle } from './CodeEditor'
import { EditorDock } from './EditorDock'
import { TABLE_SNIPPET } from './snippets'
import { MarkdownBlocks } from './MarkdownBlocks'

export type EditorDisplayMode = 'live' | 'source' | 'reading'

interface SlashItem {
  id: string
  label: string
  hint: string
  icon: string
  snippet: string
}

const SLASH_COMMANDS: SlashItem[] = [
  {
    id: 'h1',
    label: 'Heading 1',
    hint: 'Large section heading',
    icon: 'notes',
    snippet: '# ',
  },
  {
    id: 'h2',
    label: 'Heading 2',
    hint: 'Subsection heading',
    icon: 'notes',
    snippet: '## ',
  },
  {
    id: 'task',
    label: 'Task Checkbox',
    hint: 'Synced with Tasks & Calendar',
    icon: 'tasks',
    snippet: '- [ ] ',
  },
  {
    id: 'quote',
    label: 'Blockquote',
    hint: 'Editorial callout or citation',
    icon: 'file',
    snippet: '> ',
  },
  {
    id: 'code',
    label: 'Code Block',
    hint: 'Monospace fenced block',
    icon: 'slash',
    snippet: '```\n\n```',
  },
  {
    id: 'table',
    label: 'Table',
    hint: 'Structured Markdown table',
    icon: 'calendar',
    snippet: TABLE_SNIPPET,
  },
  {
    id: 'wikilink',
    label: 'Wiki Link [[…]]',
    hint: 'Bidirectional note connection',
    icon: 'link',
    snippet: '[[',
  },
]

const MENU_WIDTH = 340
const MENU_HEIGHT = 290

/** A name the vault gave by itself is shown as an empty title */
const shownTitle = (title: string) => (/^Untitled( \d+)?$/.test(title) ? '' : title)

export interface MarkdownEditorProps {
  note: NoteDocument
  allNotes: NoteDocument[]
  mode?: EditorDisplayMode
  maxWidth?: 680 | 720 | 780
  fontSize?: number
  readOnly?: boolean
  onChangeTitle?: (noteId: string, nextTitle: string) => void
  onChangeContent?: (noteId: string, nextContent: string) => void
  onAddTag?: (noteId: string, tag: string) => void
  onRemoveTag?: (noteId: string, tag: string) => void
  onSelectTag?: (tag: string) => void
  onOpenWikiLink?: (title: string) => void
  onOpenUrl?: (url: string) => void
  imageUrl?: (attachmentId: string) => Promise<string>
  /** Stores a file with the note and answers with its id */
  onAttach?: (noteId: string, file: File) => Promise<string | null>
  onAskAI?: () => void
}

export function MarkdownEditor({
  note,
  allNotes,
  mode = 'live',
  maxWidth = 720,
  fontSize = 16,
  readOnly = false,
  onChangeTitle,
  onChangeContent,
  onAddTag,
  onRemoveTag,
  onSelectTag,
  onOpenWikiLink,
  onOpenUrl,
  imageUrl,
  onAttach,
  onAskAI,
}: MarkdownEditorProps) {
  const { Icon } = useVisuals()
  const [slashOpen, setSlashOpen] = useState(false)
  const [slashQuery, setSlashQuery] = useState('')
  const [slashIndex, setSlashIndex] = useState(0)
  const [wikiOpen, setWikiOpen] = useState(false)
  const [wikiQuery, setWikiQuery] = useState('')
  const [tagInput, setTagInput] = useState('')
  const [addingTag, setAddingTag] = useState(false)
  const [title, setTitle] = useState(shownTitle(note.title))
  const [menuPlace, setMenuPlace] = useState<CSSProperties>({})
  const rootRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<CodeEditorHandle>(null)
  // What was typed to open a menu. It goes back into the text when nothing is picked.
  const typed = useRef('')

  useEffect(() => setTitle(shownTitle(note.title)), [note.title])
  // A title that is still being edited is kept when the note closes
  const titleRef = useRef({ title, note, onChangeTitle })
  titleRef.current = { title, note, onChangeTitle }
  const commitTitle = () => {
    const { title: next, note: of, onChangeTitle: save } = titleRef.current
    if (next.trim() && next.trim() !== of.title) save?.(of.id, next)
    else setTitle(shownTitle(of.title))
  }
  useEffect(
    () => () => {
      const { title: next, note: of, onChangeTitle: save } = titleRef.current
      if (next.trim() && next.trim() !== of.title) save?.(of.id, next)
    },
    [],
  )

  const filteredSlash = useMemo(
    () =>
      SLASH_COMMANDS.filter((item) =>
        matchesQuery(`${item.label} ${item.hint}`, slashQuery),
      ),
    [slashQuery],
  )

  const linkableNotes = useMemo(
    () =>
      allNotes
        .filter((candidate) => !candidate.trashed && candidate.id !== note.id)
        .filter((candidate) =>
          matchesQuery(`${candidate.title} ${candidate.tags.join(' ')}`, wikiQuery),
        )
        .slice(0, 7),
    [allNotes, note.id, wikiQuery],
  )

  const knownTitles = useMemo(
    () => new Set(allNotes.filter((n) => !n.trashed).map((n) => titleKey(n.title))),
    [allNotes],
  )

  const loadImage = useCallback(
    (id: string) => imageUrl?.(id) ?? Promise.reject(new Error('No image')),
    [imageUrl],
  )

  // Menus open at the cursor, above it when there is no room below
  const placeMenu = () => {
    const at = editorRef.current?.cursor()
    const box = rootRef.current?.getBoundingClientRect()
    if (!at || !box) return setMenuPlace({ top: 0, left: 0 })
    const left = Math.max(0, Math.min(at.left - box.left, box.width - MENU_WIDTH))
    setMenuPlace(at.bottom + MENU_HEIGHT > window.innerHeight ? { bottom: box.bottom - at.top + 6, left } : { top: at.bottom - box.top + 6, left })
  }

  const openSlash = (by = '') => {
    typed.current = by
    placeMenu()
    setWikiOpen(false)
    setSlashQuery('')
    setSlashIndex(0)
    setSlashOpen(true)
  }

  const openWiki = (by = '') => {
    typed.current = by
    placeMenu()
    setSlashOpen(false)
    setWikiQuery('')
    setWikiOpen(true)
  }

  const closeMenus = () => {
    setSlashOpen(false)
    setWikiOpen(false)
    if (typed.current) editorRef.current?.insert(typed.current)
    else editorRef.current?.focus()
    typed.current = ''
  }

  const insertSnippet = (snippet: string) => {
    if (snippet === '[[') return openWiki()
    typed.current = ''
    setSlashOpen(false)
    if (snippet.startsWith('```')) editorRef.current?.code()
    else if (snippet.endsWith(' ')) editorRef.current?.prefix(snippet)
    else editorRef.current?.insert(snippet, true)
  }

  const insertWikiLink = (targetTitle: string) => {
    typed.current = ''
    setWikiOpen(false)
    editorRef.current?.insert(`[[${targetTitle}]]`)
  }

  const attachFiles = async (files: File[]) => {
    const links: string[] = []
    for (const file of files) {
      const id = await onAttach?.(note.id, file)
      const name = (file.name || 'image.png').replace(/[[\]]/g, '')
      if (id) links.push(`${file.type.startsWith('image/') ? '!' : ''}[${name}](attachment:${id})`)
    }
    return links.join('\n')
  }

  return (
    <div
      ref={rootRef}
      className="rn-editor"
      style={
        {
          '--editor-measure': `${maxWidth}px`,
          '--editor-font-size': `${fontSize}px`,
        } as CSSProperties
      }
    >
      {/* Slash Command Menu Popover */}
      {slashOpen && (
        <div className="rn-editor__floating-menu" style={menuPlace} role="dialog" aria-label="Slash commands">
          <div className="rn-editor__floating-head">
            <span className="rn-eyebrow">// BLOCK COMMANDS (/)</span>
            <input
              type="text"
              value={slashQuery}
              onChange={(e) => {
                setSlashQuery(e.target.value)
                setSlashIndex(0)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') closeMenus()
                if (e.key === 'ArrowDown' && filteredSlash.length) {
                  e.preventDefault()
                  setSlashIndex((i) => (i + 1) % filteredSlash.length)
                }
                if (e.key === 'ArrowUp' && filteredSlash.length) {
                  e.preventDefault()
                  setSlashIndex((i) => (i - 1 + filteredSlash.length) % filteredSlash.length)
                }
                if (e.key === 'Enter' && filteredSlash[slashIndex]) {
                  e.preventDefault()
                  insertSnippet(filteredSlash[slashIndex].snippet)
                }
              }}
              placeholder="Filter blocks…"
              aria-label="Filter slash commands"
              className="rn-input rn-input--sm"
              autoFocus
            />
          </div>
          <div className="rn-editor__floating-list" role="listbox">
            {filteredSlash.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                role="option"
                aria-selected={idx === slashIndex}
                className={`rn-editor__floating-item ${
                  idx === slashIndex ? 'is-selected' : ''
                }`.trim()}
                onClick={() => insertSnippet(cmd.snippet)}
              >
                <Icon name={cmd.icon} size={14} />
                <div className="rn-editor__floating-text">
                  <strong>{cmd.label}</strong>
                  <span>{cmd.hint}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Wiki Link [[...]] Picker Popover */}
      {wikiOpen && (
        <div className="rn-editor__floating-menu" style={menuPlace} role="dialog" aria-label="Insert wiki link">
          <div className="rn-editor__floating-head">
            <span className="rn-eyebrow">// LINK TO NOTE ([[)</span>
            <input
              type="text"
              value={wikiQuery}
              onChange={(e) => setWikiQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') closeMenus()
                if (e.key === 'Enter' && (linkableNotes[0] || wikiQuery.trim())) {
                  e.preventDefault()
                  insertWikiLink(linkableNotes[0]?.title ?? wikiQuery.trim())
                }
              }}
              placeholder="Search note title…"
              aria-label="Search note to link"
              className="rn-input rn-input--sm"
              autoFocus
            />
          </div>
          <div className="rn-editor__floating-list" role="listbox">
            {linkableNotes.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                role="option"
                aria-selected={false}
                className="rn-editor__floating-item"
                onClick={() => insertWikiLink(candidate.title)}
              >
                <Icon name="notes" size={14} />
                <div className="rn-editor__floating-text">
                  <strong>{candidate.title}</strong>
                  <span>{candidate.excerpt}</span>
                </div>
              </button>
            ))}
            {linkableNotes.length === 0 && (
              <p className="rn-empty-inline">
                No matching note. Press Enter to link to a new note{' '}
                <code>[[{wikiQuery || 'New Note'}]]</code>.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Calm, Texture-Free Writing Column */}
      <article
        className="rn-editor__paper"
        data-codemirror-mount="true"
        onMouseDown={(e) => {
          // The empty page below the text belongs to the text
          const target = e.target as HTMLElement
          if (target !== e.currentTarget && !target.classList.contains('rn-cm')) return
          e.preventDefault()
          editorRef.current?.focusEnd()
        }}
      >
        {/* Editable Note Title */}
        <input
          type="text"
          value={title}
          readOnly={readOnly || mode === 'reading'}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              commitTitle()
              editorRef.current?.focus()
            } else if (e.key === 'Escape') setTitle(shownTitle(note.title))
          }}
          aria-label="Note title"
          placeholder="New page"
          className="rn-editor__title-input"
        />

        {/* Tag Bar */}
        <div className={`rn-editor__tags ${note.tags.length || addingTag ? '' : 'is-empty'}`.trim()} aria-label="Note tags">
          {note.tags.map((tag) => (
            <span key={tag} className="rn-tag-chip">
              <button
                type="button"
                className="rn-tag-chip__label"
                onClick={() => onSelectTag?.(tag)}
              >
                #{tag}
              </button>
              {!readOnly && mode !== 'reading' && onRemoveTag && (
                <button
                  type="button"
                  className="rn-tag-chip__remove"
                  aria-label={`Remove tag ${tag}`}
                  onClick={() => onRemoveTag(note.id, tag)}
                >
                  ✕
                </button>
              )}
            </span>
          ))}

          {!readOnly && mode !== 'reading' && (
            <>
              {addingTag ? (
                <form
                  className="rn-tag-add-form"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const clean = tagInput.replace(/^#/, '').trim()
                    if (clean) onAddTag?.(note.id, clean)
                    setTagInput('')
                    setAddingTag(false)
                  }}
                >
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onBlur={() => setAddingTag(false)}
                    placeholder="tag…"
                    aria-label="New tag name"
                    className="rn-tag-add-input"
                    autoFocus
                  />
                </form>
              ) : (
                <button
                  type="button"
                  className="rn-tag-add-btn"
                  onClick={() => setAddingTag(true)}
                >
                  + tag
                </button>
              )}
            </>
          )}
        </div>

        {/* Content Surface */}
        {mode === 'reading' ? (
          <div className="rn-editor__prose">
            <MarkdownBlocks
              content={note.content}
              readOnly={readOnly}
              knownTitles={knownTitles}
              imageUrl={loadImage}
              onToggleLine={(line, done) => onChangeContent?.(note.id, checkLine(note.content, line, done))}
              onOpenWikiLink={onOpenWikiLink}
              onSelectTag={onSelectTag}
              onOpenUrl={onOpenUrl}
            />
          </div>
        ) : (
          <CodeEditor
            ref={editorRef}
            value={note.content}
            live={mode === 'live'}
            readOnly={readOnly}
            knownTitles={knownTitles}
            imageUrl={loadImage}
            onChange={(content) => onChangeContent?.(note.id, content)}
            onSlash={() => openSlash('/')}
            onWiki={() => openWiki('[[')}
            onFiles={attachFiles}
            onOpenWikiLink={(target) => onOpenWikiLink?.(target)}
            onSelectTag={(tag) => onSelectTag?.(tag)}
            onOpenUrl={(url) => onOpenUrl?.(url)}
          />
        )}
      </article>

      {!readOnly && mode !== 'reading' && (
        <EditorDock editor={editorRef} empty={!note.content.trim()} onLink={() => openWiki()} onMore={() => openSlash()} onAskAI={onAskAI} />
      )}
    </div>
  )
}
