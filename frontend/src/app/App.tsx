import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { client } from '../api/client'
import { AppShell } from '../components/layout/AppShell'
import { TitleBar } from '../components/layout/TitleBar'
import { Explorer } from '../components/navigation/Explorer'
import { NavigationRail } from '../components/navigation/NavigationRail'
import { AssistantPanel } from '../components/panels/AssistantPanel'
import { CommandPalette } from '../components/panels/CommandPalette'
import { Button } from '../components/primitives/Button'
import { visuals } from '../design/visuals'
import {
  LAYOUT_LIMITS,
  type CommandAction,
  type ContextMention,
  type LayoutState,
  type TaskItem,
  type ViewId,
  type WorkspacePattern,
} from '../design/types'
import { addDays, momentOf, todayIn } from '../domain/dates'
import { addTag, linkMention, removeTag, titleKey } from '../domain/text'
import { backlinksOf, nearestEvent, roadmapDates, timeLabel, toEvents, toFolders, toNote, toNotification, toSpaces, toTask } from '../domain/views'
import { AIWorkspace } from '../features/ai/AIWorkspace'
import { CalendarView } from '../features/calendar/CalendarView'
import { NotesView } from '../features/notes/NotesView'
import { NotificationsView } from '../features/notifications/NotificationsView'
import { SearchView } from '../features/search/SearchView'
import { SettingsView, type SettingsSectionId } from '../features/settings/SettingsView'
import { TasksView } from '../features/tasks/TasksView'
import { useStudyTimer } from '../features/planning/academic/timer'
import { planDates } from '../features/planning/logic'
import { PlanningView, usePlanning } from '../features/planning/PlanningView'
import { PLANNING_TEMPLATE_CATALOG } from '../features/planning/types'
import { planItems, type PlanItem } from '../features/planning/summary'
import { TodayPlans } from '../features/planning/TodayPlans'
import { TodayView } from '../features/today/TodayView'
import * as vault from '../stores/vault'
import { ConfirmDialog, LookDialog, type ConfirmRequest, type LookRequest } from './dialogs'
import { SHORTCUTS } from './shortcuts'
import { ALL_EVENTS, ALL_NOTES, ALL_TASKS, noteMention, useAssistant } from './useAssistant'

const titles: Record<ViewId, string> = {
  today: 'Today',
  notes: 'Notes',
  tasks: 'Tasks',
  calendar: 'Calendar',
  ai: 'AI Workspace',
  planning: 'Planning',
  search: 'Search',
  notifications: 'Notifications',
  settings: 'Settings',
}
const views = Object.keys(titles) as ViewId[]
/** Trash is the only part that starts closed */
const NOTHING_CLOSED: Record<string, boolean> = { trash: true }
const PATTERNS: WorkspacePattern[] = ['orbit', 'grid', 'horizon', 'prism']
const isMac = navigator.platform.startsWith('Mac')

const FIRST_LAYOUT: LayoutState = {
  view: 'today',
  explorerOpen: true,
  assistantOpen: true,
  focusMode: false,
  explorerWidth: LAYOUT_LIMITS.explorerDefault,
  assistantWidth: LAYOUT_LIMITS.assistantDefault,
}

/** Where the user was, kept between starts */
interface Place {
  layout: LayoutState
  spaceId: string | null
  noteId: string | null
  threadId: string | null
}

export function App() {
  const status = vault.useVault((s) => s.status)
  const error = vault.useVault((s) => s.error)
  useEffect(() => void vault.load(), [])
  if (status === 'loading') return null
  if (status === 'error') {
    return (
      <div className="rn-page" role="alert">
        <span className="rn-eyebrow">// VAULT READ ERROR</span>
        <h1 className="rn-display-title">Your vault could not be opened</h1>
        <p>{error}</p>
        <div>
          <Button variant="primary" onClick={() => void vault.load()}>
            Try again
          </Button>
        </div>
      </div>
    )
  }
  return <Workspace />
}

/** Changes every minute, so days and "5m ago" labels stay right */
function useMinute() {
  const [minute, setMinute] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setMinute((m) => m + 1), 60_000)
    return () => clearInterval(timer)
  }, [])
  return minute
}

const focusOn = (selector: string) =>
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus()))

function Workspace() {
  const data = vault.useVault()
  const { settings, preferences: prefs, notice } = data
  const { timezone } = prefs
  const minute = useMinute()
  const today = todayIn(timezone)

  const saved = settings.place as Partial<Place> | undefined
  const [layout, setLayout] = useState<LayoutState>({ ...FIRST_LAYOUT, ...saved?.layout, focusMode: false })
  const [chosenSpace, setSpace] = useState(saved?.spaceId)
  // The chosen one may be deleted
  const spaceId = (data.spaces.find((s) => s.id === chosenSpace) ?? data.spaces[0]).id
  const [noteId, setNote] = useState<string | null>(saved?.noteId ?? null)
  const [threadId, setThread] = useState<string | null>(saved?.threadId ?? data.threads[0]?.id ?? null)
  const [palette, setPalette] = useState(false)
  const [target, setTarget] = useState<{ id: string } | null>(null)
  const planning = usePlanning(spaceId)
  const [calendarDate, setCalendarDate] = useState<string | undefined>()
  const [section, setSection] = useState<SettingsSectionId>()
  const [tag, setTag] = useState<string | null>(null)
  const [naming, setNaming] = useState<LookRequest | null>(null)
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null)
  const selection = useRef('')
  const theme = settings.theme === 'paper' ? 'paper' : 'ink'

  const byId = useMemo(() => new Map(data.notes.map((n) => [n.id, n])), [data.notes])
  const spaces = useMemo(() => toSpaces(data.spaces, data.notes), [data.spaces, data.notes])
  const folders = useMemo(() => toFolders(data.folders), [data.folders])
  const plainNotes = useMemo(() => data.notes.map((n) => toNote(n, timezone)), [data.notes, timezone, minute])
  const tasks = useMemo(() => data.tasks.map((t) => toTask(t, byId, today)), [data.tasks, byId, today])
  const events = useMemo(() => toEvents(data.events, byId), [data.events, byId])
  const calendarItems = useMemo(() => [...events, ...roadmapDates(data.roadmaps, timezone), ...planDates(data.records, today, timezone)], [events, data.roadmaps, data.records, today, timezone])
  const plans = useMemo(() => planItems(data.records.plans, data.roadmaps), [data.records.plans, data.roadmaps])
  useStudyTimer()
  const alerts = useMemo(
    () => data.notifications.filter((n) => !n.snoozedUntil).map((n) => toNotification(n, timezone)),
    [data.notifications, timezone, minute],
  )
  const activeNoteId = (noteId && byId.has(noteId) ? noteId : plainNotes.find((n) => !n.trashed)?.id) ?? null
  const notes = useMemo(() => {
    const active = layout.view === 'notes' && activeNoteId ? byId.get(activeNoteId) : undefined
    if (!active) return plainNotes
    const backlinks = backlinksOf(active, data.notes, data.spaces, timezone)
    return plainNotes.map((n) => (n.id === active.id ? { ...n, backlinks } : n))
  }, [plainNotes, layout.view, activeNoteId, data.notes, data.spaces, timezone])

  const activeNote = notes.find((n) => n.id === activeNoteId)
  const daily = plainNotes.find((n) => n.dailyDate === today && !n.trashed)

  const assistant = useAssistant({ spaceId, timezone, today, threadId, onThreadChange: setThread, notes: plainNotes, tasks, events, plans, activeNoteId })

  /* ---- Moving around ---- */

  const patch = (change: Partial<LayoutState>) => setLayout((old) => ({ ...old, ...change }))
  const navigate = (view: ViewId) => {
    setTarget(null)
    setCalendarDate(undefined)
    setSection(undefined)
    patch({ view })
  }
  const openImport = () => {
    navigate('settings')
    setSection('import')
  }
  const jump = (view: 'tasks' | 'calendar', id: string) => {
    setTarget({ id })
    patch({ view })
  }
  const toggleAssistant = () => {
    if (layout.view === 'ai') patch({ view: 'today', assistantOpen: true, focusMode: false })
    else patch({ assistantOpen: layout.focusMode || !layout.assistantOpen, focusMode: false })
  }
  const openNote = (id: string) => {
    const found = vault.useVault.getState().notes.find((n) => n.id === id)
    if (!found) return
    setSpace(found.spaceId)
    setNote(id)
    setTag(null)
    navigate('notes')
  }
  const createNote = (inSpace = spaceId, folderId: string | null = null, title?: string) => {
    openNote(vault.createNote({ spaceId: inSpace, folderId, title }))
    if (!title) focusOn('.rn-editor__title-input')
  }
  const newTask = () => {
    navigate('tasks')
    focusOn('.rn-task-composer__input')
  }
  const openPalette = () => {
    selection.current = window.getSelection()?.toString().trim() ?? ''
    setPalette(true)
  }
  const openMention = (item: ContextMention) => {
    if (item.kind === 'plan') return openPlan(item.id)
    const view = item.kind === 'note' ? 'notes' : item.kind === 'task' ? 'tasks' : 'calendar'
    if (item.id === `all-${item.kind}`) navigate(view)
    else if (view === 'notes') openNote(item.id)
    else jump(view, item.id)
  }
  const openTitle = (title: string) => {
    const found = plainNotes.find((n) => !n.trashed && titleKey(n.title) === titleKey(title))
    if (found) openNote(found.id)
    else vault.notify(`There is no note called “${title}”.`)
  }

  /* ---- AI suggestions wait in the composer until they are sent ---- */

  const suggest = (text: string, mentions: ContextMention[]) => {
    assistant.suggest(text, mentions)
    if (layout.view !== 'ai') patch({ assistantOpen: true, focusMode: false })
    focusOn('.rn-composer__input')
  }
  const planDay = () => {
    suggest('Plan my day. Look at my open tasks and the calendar, and suggest times for what matters most today.', [
      ...(daily ? [noteMention(daily)] : []),
      ALL_TASKS,
      ALL_EVENTS,
    ])
  }

  /* ---- Notes ---- */

  const contentOf = (id: string) => vault.useVault.getState().notes.find((n) => n.id === id)?.content ?? ''
  const deleteForever = (id: string) =>
    setConfirming({
      title: 'Delete this note forever?',
      detail: `“${byId.get(id)?.title}”, its tasks and its attachments are deleted. This cannot be undone.`,
      action: 'Delete forever',
      onConfirm: () => void vault.purgeNote(id),
    })
  const deleteFolder = (id: string) =>
    setConfirming({
      title: 'Delete this folder?',
      detail: `“${folders.find((f) => f.id === id)?.name}” is deleted. Its notes stay in the space.`,
      action: 'Delete folder',
      onConfirm: () => void vault.deleteFolder(id),
    })
  const deleteSpace = (id: string) => {
    const into = spaces.find((s) => s.id !== id)
    if (!into) return
    setConfirming({
      title: 'Delete this space?',
      detail: `“${spaces.find((s) => s.id === id)?.name}” is deleted. Its notes, folders, tasks, events and plans move to “${into.name}”.`,
      action: 'Delete space',
      onConfirm: () => void vault.deleteSpace(id, into.id),
    })
  }
  const noteActions = {
    notes,
    onSelectNote: openNote,
    onTogglePin: (id: string) => vault.updateNote(id, { pinned: !byId.get(id)?.pinned }),
    onMoveToTrash: (id: string) => vault.updateNote(id, { trashed: true }),
    onRestoreFromTrash: (id: string) => vault.updateNote(id, { trashed: false }),
    onDeleteForever: deleteForever,
  }

  /* ---- Planning ---- */

  const openPlan = (id: string) => {
    const plan = plans.find((p) => p.id === id)
    if (plan) {
      setSpace(plan.spaceId)
      planning.select(id)
    }
    navigate('planning')
  }
  const deletePlan = (plan: PlanItem) =>
    setConfirming(
      plan.template === 'roadmap'
        ? {
            title: 'Delete this roadmap?',
            detail: `“${plan.title}”, its stages, milestones and attachments are deleted. Linked tasks and notes stay. This cannot be undone.`,
            action: 'Delete roadmap',
            onConfirm: () => void vault.deleteRoadmap(plan.id),
          }
        : {
            title: 'Delete this plan?',
            detail: `“${plan.title}” and everything in it are deleted. Linked notes, tasks and events stay. This cannot be undone.`,
            action: 'Delete plan',
            onConfirm: () => void vault.deleteRecords([{ table: 'plans', id: plan.id }]),
          },
    )

  /* ---- Tasks ---- */

  const updateTask = (id: string, fields: Partial<TaskItem>) => {
    const task = tasks.find((t) => t.id === id)
    if (!task) return
    const has = (key: keyof TaskItem) => key in fields
    let dueDate = has('dueDate') ? fields.dueDate! : task.dueDate
    if (fields.bucket === 'inbox') dueDate = null
    else if (fields.bucket === 'today') dueDate = today
    else if (fields.bucket === 'upcoming' && (!dueDate || dueDate <= today)) dueDate = addDays(today, 1)
    const retitled = fields.title !== undefined && fields.title !== task.title
    void vault.updateTask(id, {
      ...(dueDate !== task.dueDate && { dueDate }),
      ...(fields.completed !== undefined && fields.completed !== task.completed && { completed: fields.completed }),
      ...(fields.priority && { priority: fields.priority }),
      ...(has('scheduledTime') && { dueTime: fields.scheduledTime ?? null }),
      ...(has('durationMinutes') && { durationMinutes: fields.durationMinutes ?? null }),
      ...(has('linkedNoteId') && { noteId: fields.linkedNoteId ?? null }),
      ...(retitled && { title: [fields.title, ...task.tags.map((t) => '#' + t)].join(' ') }),
    })
  }
  const shared = { notes, tasks, events, spaces, today, onOpenNote: openNote, onToggleTask: vault.toggleTask }

  /* ---- Command palette ---- */

  const actions: CommandAction[] = !palette
    ? []
    : [
        ...views.map((view): CommandAction => ({
          id: view,
          group: 'Navigation',
          title: titles[view],
          icon: view,
          onSelect: () => navigate(view),
        })),
        { id: 'new', group: 'Notes', title: 'New note', icon: 'plus', shortcut: ['⌘', 'N'], onSelect: () => createNote() },
        ...PLANNING_TEMPLATE_CATALOG.map(({ id, name, tagline }): CommandAction => ({
          id: 'new-' + id,
          group: 'Workspace',
          title: `New ${name}`,
          icon: 'planning',
          keywords: 'Planning ' + tagline,
          onSelect: () => {
            navigate('planning')
            planning.select(null)
            planning.create(id)
          },
        })),
        ...plans.map((plan): CommandAction => ({
          id: 'plan-' + plan.id,
          group: 'Workspace',
          title: plan.title,
          subtitle: 'Planning · ' + plan.kind,
          icon: 'planning',
          onSelect: () => openPlan(plan.id),
        })),
        { id: 'sync', group: 'Workspace', title: 'Sync & Backup', icon: 'settings', keywords: 'icloud google proton drive restore', onSelect: () => { navigate('settings'); setSection('sync') } },
        { id: 'daily', group: 'Notes', title: 'Open today’s daily note', icon: 'today', onSelect: () => openNote(vault.dailyNote(today)) },
        { id: 'import', group: 'Notes', title: 'Import notes', icon: 'upload', keywords: 'obsidian apple notes notion evernote bear keep markdown', onSelect: openImport },
        ...plainNotes
          .filter((n) => !n.trashed)
          .map((n): CommandAction => ({
            id: n.id,
            group: 'Notes',
            title: n.title,
            keywords: [n.excerpt, ...n.tags.map((t) => '#' + t)].join(' '),
            icon: 'file',
            onSelect: () => openNote(n.id),
          })),
        { id: 'new-task', group: 'Tasks', title: 'New task', icon: 'plus', shortcut: ['⌘', '⇧', 'T'], onSelect: newTask },
        ...tasks.map((task): CommandAction => ({
          id: 'task-' + task.id,
          group: 'Tasks',
          title: task.title,
          icon: 'tasks',
          subtitle: task.completed ? 'Completed' : (task.dueLabel ?? task.bucket),
          keywords: task.tags.join(' '),
          onSelect: () => jump('tasks', task.id),
        })),
        ...data.events.flatMap((record): CommandAction[] => {
          const event = nearestEvent(events, record.id, today)
          if (!event) return []
          return [
            {
              id: 'event-' + record.id,
              group: 'Calendar',
              title: event.title,
              icon: 'calendar',
              subtitle: `${event.date} · ${timeLabel(event)}`,
              onSelect: () => jump('calendar', record.id),
            },
          ]
        }),
        { id: 'assistant', group: 'AI', title: 'Toggle AI panel', icon: 'assistant', shortcut: ['⌘', 'J'], onSelect: toggleAssistant },
        { id: 'plan-day', group: 'AI', title: 'Plan day with AI', icon: 'ai', onSelect: planDay },
        {
          id: 'week',
          group: 'AI',
          title: 'Summarize my week with AI',
          icon: 'ai',
          onSelect: () => suggest('Summarize my last seven days from my notes and calendar, and list what is still open.', [ALL_NOTES, ALL_TASKS, ALL_EVENTS]),
        },
        ...(activeNote && !activeNote.trashed
          ? [
              { id: 'summarize', title: `Summarize “${activeNote.title}”`, text: 'Summarize this note in a few points.', more: [] },
              { id: 'extract', title: `Extract tasks from “${activeNote.title}”`, text: 'Find the things to do in this note and propose them as tasks.', more: [] },
              { id: 'related', title: `Find notes related to “${activeNote.title}”`, text: 'Which of my other notes are related to this one? Propose links where they help.', more: [ALL_NOTES] },
              ...(selection.current
                ? [
                    {
                      id: 'edit-selection',
                      title: 'Edit the selected text with AI',
                      text: `Improve this passage of the note:\n\n${selection.current.split('\n').map((l) => '> ' + l).join('\n')}\n\n`,
                      more: [],
                    },
                  ]
                : []),
            ].map((a): CommandAction => ({
              id: a.id,
              group: 'AI',
              title: a.title,
              icon: 'ai',
              onSelect: () => suggest(a.text, [noteMention(activeNote), ...a.more]),
            }))
          : []),
        {
          id: 'focus',
          group: 'Workspace',
          title: 'Toggle focus mode',
          icon: 'focus',
          onSelect: () => patch({ focusMode: !layout.focusMode }),
        },
        {
          id: 'explorer',
          group: 'Workspace',
          title: 'Toggle Explorer',
          icon: 'sidebar',
          onSelect: () => patch({ explorerOpen: layout.focusMode || !layout.explorerOpen, focusMode: false }),
        },
        {
          id: 'theme',
          group: 'Workspace',
          title: theme === 'ink' ? 'Use Archival Paper' : 'Use Midnight Ink',
          icon: 'settings',
          onSelect: () => vault.saveSetting('theme', theme === 'ink' ? 'paper' : 'ink'),
        },
      ]

  /* ---- Effects ---- */

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.dataset.reducedMotion = String(prefs.reducedMotion)
    root.dataset.density = prefs.density
  }, [theme, prefs])
  const firstPlace = useRef(true)
  useEffect(() => {
    if (firstPlace.current) firstPlace.current = false
    else vault.saveSetting('place', { layout, spaceId, noteId, threadId } satisfies Place)
  }, [layout, spaceId, noteId, threadId])
  useEffect(() => {
    document.getElementById('rn-main-workspace')?.scrollTo(0, 0)
  }, [layout.view, noteId])
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => vault.notify(''), 4200)
    return () => clearTimeout(timeout)
  }, [notice])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (!(isMac ? e.metaKey : e.ctrlKey) || e.altKey || e.defaultPrevented || naming || confirming) return
      const key = e.key.toLowerCase()
      if (key === 'k' || (key === 'p' && !e.shiftKey)) {
        if (palette) setPalette(false)
        else openPalette()
      } else if (key === ',') {
        setPalette(false)
        navigate('settings')
      } else if (e.shiftKey && (key === 't' || key === 'n')) newTask()
      else if (key === 'n') createNote()
      else if (key === 'j') toggleAssistant()
      else if (key === '\\') patch({ explorerOpen: !layout.explorerOpen })
      else if (key === 'enter' && e.shiftKey) patch({ focusMode: !layout.focusMode })
      else if (key === 'f' && e.shiftKey) navigate('search')
      else if (/^[1-6]$/.test(key) && !e.shiftKey) navigate(views[Number(key) - 1])
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })

  const imageUrl = useCallback((id: string) => vault.attachmentUrl(id), [])
  const recent = (settings.searches as string[] | undefined) ?? []
  const assistantProps = {
    ...assistant.props,
    onOpenMentionTarget: openMention,
    onOpenWikiLink: openTitle,
    onOpenUrl: vault.openUrl,
    onExpandWorkspace: () => navigate('ai'),
    onClosePanel: () => patch({ assistantOpen: false }),
  }

  /* ---- Screens ---- */

  const screen = () => {
    switch (layout.view) {
      case 'today':
        return (
          <TodayView
            {...shared}
            events={calendarItems}
            plans={<TodayPlans tasks={tasks} today={today} onOpen={openPlan} />}
            dailyNote={daily}
            onDailyChange={(content) => void vault.dailyNote(today, content)}
            onOpenDaily={() => openNote(vault.dailyNote(today))}
            onNavigateView={navigate}
            onPlanWithAI={planDay}
            onQuickCapture={(entry) => {
              if (!entry.asTask) return
              void vault.createTask({ spaceId, noteId: null, title: entry.text, priority: 'none', dueDate: today, dueTime: null, durationMinutes: null })
            }}
          />
        )
      case 'notes':
        return (
          <NotesView
            {...noteActions}
            spaces={spaces}
            folders={folders}
            tasks={tasks}
            activeNoteId={activeNoteId}
            onToggleTask={vault.toggleTask}
            onCreateNote={(title) => createNote(activeNote?.spaceId, null, title)}
            editorMaxWidth={prefs.editorMaxWidth}
            editorFontSize={prefs.editorFontSize}
            activeTagFilter={tag}
            onFilterByTag={setTag}
            onChangeContent={vault.editNote}
            onChangeTitle={(id, title) => void vault.renameNote(id, title)}
            onAddTag={(id, t) => vault.editNote(id, addTag(contentOf(id), t))}
            onRemoveTag={(id, t) => vault.editNote(id, removeTag(contentOf(id), t))}
            onMoveNote={(id, toSpace, folderId) => vault.updateNote(id, { spaceId: toSpace, folderId })}
            onOpenImport={openImport}
            onAskAI={(id) => {
              const note = plainNotes.find((n) => n.id === id)
              suggest('', note ? [noteMention(note)] : [])
            }}
            onExportMarkdown={(id) => void vault.exportNote(id)}
            onLinkUnlinkedMention={(id, source) => vault.editNote(source, linkMention(contentOf(source), byId.get(id)!.title))}
            onOpenAttachment={(id) => void vault.openAttachment(id)}
            onOpenUrl={(url) => {
              if (url.startsWith('attachment:')) void vault.openAttachment(url.slice(11))
              else void vault.openUrl(url)
            }}
            onAttach={vault.attach}
            imageUrl={imageUrl}
          />
        )
      case 'tasks':
        return (
          <TasksView
            {...shared}
            target={target}
            onOpenCalendar={(date) => {
              navigate('calendar')
              setCalendarDate(date)
            }}
            onCreateTask={(draft) => {
              const dueDate = draft.dueDate ?? (draft.bucket === 'today' ? today : draft.bucket === 'upcoming' ? addDays(today, 1) : null)
              void vault.createTask({
                spaceId: byId.get(draft.linkedNoteId ?? '')?.spaceId ?? spaceId,
                noteId: draft.linkedNoteId ?? null,
                title: draft.title,
                priority: draft.priority,
                dueDate,
                dueTime: draft.scheduledTime ?? null,
                durationMinutes: null,
              })
            }}
            onUpdateTask={updateTask}
            onDeleteTask={(id) => void vault.deleteTask(id)}
          />
        )
      case 'calendar':
        return (
          <CalendarView
            {...shared}
            target={target}
            events={calendarItems}
            onOpenPlan={openPlan}
            records={data.events}
            initialDate={calendarDate}
            timezone={timezone}
            onTimezoneChange={(zone) => vault.setPreferences({ timezone: zone })}
            onSaveEvent={(event) => {
              const old = data.events.find((e) => e.id === event.id)
              void vault.saveEvent({ ...event, spaceId: byId.get(event.noteId ?? '')?.spaceId ?? old?.spaceId ?? spaceId })
            }}
            onDeleteEvent={(id) => void vault.deleteEvent(id)}
            onImportICS={() => void vault.importIcs(spaceId)}
            onExportICS={() => void vault.exportIcs()}
          />
        )
      case 'planning':
        return (
          <PlanningView
            {...shared}
            library={planning}
            timezone={timezone}
            onDelete={deletePlan}
            onOpenEvent={(id) => jump('calendar', id)}
            onAskAI={(text, mentions = []) => suggest(text, mentions)}
            onConfirm={setConfirming}
            onOpenTask={(id) => jump('tasks', id)}
            onOpenCalendarDate={(date) => { navigate('calendar'); setCalendarDate(date) }}
            onGenerateWithAI={(hint) => suggest(
              'Draft a roadmap with stages, dates and milestones for ' + (hint || 'my project') + '. Wait for approval.',
              [],
            )}
          />
        )
      case 'ai':
        return (
          <AIWorkspace
            {...assistantProps}
            onTogglePinThread={assistant.togglePin}
            onDeleteThread={(id) =>
              setConfirming({
                title: 'Delete this conversation?',
                detail: 'Its messages are deleted. Changes you approved stay in your vault.',
                action: 'Delete conversation',
                onConfirm: () => {
                  setThread(null)
                  void vault.deleteThread(id)
                },
              })
            }
          />
        )
      case 'search':
        return (
          <SearchView
            {...shared}
            onOpenItem={jump}
            onSearch={vault.search}
            recentQueries={recent}
            onRememberQuery={(query) => vault.saveSetting('searches', [query, ...recent.filter((q) => q !== query)].slice(0, 6))}
          />
        )
      case 'notifications':
        return (
          <NotificationsView
            notifications={alerts}
            macosEnabled={prefs.macosNotifications}
            onToggleRead={(id) => vault.markRead(id, !alerts.find((a) => a.id === id)?.read)}
            onMarkAllRead={() => vault.markRead(null, true)}
            onOpenTarget={(view, id) => {
              const alert = alerts.find((a) => a.targetView === view && a.targetId === id && !a.read)
              if (alert) vault.markRead(alert.id, true)
              if (view === 'ai' && id) setThread(id)
              if (view === 'notes' && id) openNote(id)
              else if (view === 'planning' && id) openPlan(id)
              else if ((view === 'tasks' || view === 'calendar') && id) jump(view, id)
              else navigate(view)
            }}
            onSnooze={(id, duration) => {
              const minutes = duration === '15 minutes' ? 15 : 60
              vault.snooze(id, duration.startsWith('Tomorrow') ? momentOf(addDays(today, 1), '09:00', timezone) : new Date(Date.now() + minutes * 60_000))
            }}
            onConfigurePermissions={() => navigate('settings')}
          />
        )
      case 'settings':
        return (
          <SettingsView
            key={section}
            initialSection={section}
            imports={{ spaces, spaceId, onImport: vault.importNotes }}
            sync={{ spaces, onConfirm: setConfirming }}
            preferences={prefs}
            onUpdatePreferences={vault.setPreferences}
            themeMode={theme}
            onThemeModeChange={(mode) => vault.saveSetting('theme', mode)}
            agents={assistant.agents}
            shortcuts={SHORTCUTS}
            onRescanAgents={() => void vault.detectAgents().then(() => vault.notify('Looked for the CLI agents again'))}
            onChooseAgent={(agent) => void vault.chooseAgent(agent)}
            onImportICS={() => void vault.importIcs(spaceId)}
            onExportICS={() => void vault.exportIcs()}
            onExportMarkdownVault={() => void vault.exportVault()}
          />
        )
    }
  }

  const visible = { ...layout, assistantOpen: layout.assistantOpen && layout.view !== 'ai' && !layout.focusMode }
  const stored = { saved: 'Local SQLite · Saved', saving: 'Local SQLite · Saving…', failed: 'Local SQLite · Not saved' }
  return (
    <AppShell
      visuals={visuals}
      layout={visible}
      onLayoutChange={patch}
      titleBar={
        <TitleBar
          layout={visible}
          onLayoutChange={(change) => (change.assistantOpen === undefined ? patch(change) : toggleAssistant())}
          onOpenCommandPalette={openPalette}
          activeSpaceName={spaces.find((s) => s.id === spaceId)?.name}
          activeDocumentTitle={layout.view === 'notes' ? activeNote?.title : undefined}
          activeAgentId={assistant.agentId}
          activeAgentStatus={assistant.props.isStreaming ? 'streaming' : assistant.agents.find((a) => a.id === assistant.agentId)?.status}
          pendingApprovalsCount={assistant.pending}
          syncStatusLabel={client.desktop ? stored[data.saving] : 'Preview · In memory'}
        />
      }
      rail={
        <NavigationRail
          activeView={layout.view}
          onSelectView={navigate}
          unreadNotifications={alerts.filter((a) => !a.read).length}
          pendingTasksCount={tasks.filter((t) => t.bucket === 'today').length}
        />
      }
      explorer={
        <Explorer
          {...noteActions}
          activeNoteId={layout.view === 'notes' ? activeNoteId : null}
          spaces={spaces}
          activeSpaceId={spaceId}
          onSelectSpace={setSpace}
          folders={folders}
          onCreateNote={createNote}
          onCreateFolder={(inSpace, folderId) => {
            const home = folders.find((f) => f.id === folderId)
            setNaming({
              kind: 'folder',
              title: home ? `New folder in ${home.name}` : 'New folder',
              action: 'Create folder',
              onSave: (name, look) => vault.saveFolder(null, { spaceId: inSpace, folderId }, name, look),
            })
          }}
          onCustomizeFolder={(id) => {
            const folder = folders.find((f) => f.id === id)
            if (!folder) return
            setNaming({
              kind: 'folder',
              title: 'Customize folder',
              action: 'Save',
              name: folder.name,
              look: folder,
              onSave: (name, look) => vault.saveFolder(id, { spaceId: folder.spaceId, folderId: folder.parentId }, name, look),
              onDelete: () => deleteFolder(id),
            })
          }}
          onDeleteFolder={deleteFolder}
          onMoveItems={vault.moveItems}
          onArrange={vault.arrange}
          closed={(settings.closed as Record<string, boolean> | undefined) ?? NOTHING_CLOSED}
          onClosedChange={(closed) => vault.saveSetting('closed', closed)}
          onCreateSpace={() =>
            setNaming({
              kind: 'space',
              title: 'New space',
              action: 'Create space',
              onSave: (name, look) => vault.saveSpace(null, name, look, PATTERNS[spaces.length % PATTERNS.length]),
            })
          }
          onCustomizeSpace={(id) => {
            const space = spaces.find((s) => s.id === id)
            if (!space) return
            setNaming({
              kind: 'space',
              title: 'Customize space',
              action: 'Save',
              name: space.name,
              look: space,
              onSave: (name, look) => vault.saveSpace(id, name, look, space.pattern),
              // Notes and tasks need a space, so the last one stays
              onDelete: spaces.length > 1 ? () => deleteSpace(id) : undefined,
            })
          }}
        />
      }
      assistant={<AssistantPanel {...assistantProps} />}
      commandPalette={<CommandPalette open={palette} onClose={() => setPalette(false)} actions={actions} />}
    >
      {screen()}
      {naming && <LookDialog request={naming} onClose={() => setNaming(null)} />}
      {confirming && <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />}
      {notice && (
        <div className="rn-preview-notice" role="status">
          {notice}
        </div>
      )}
    </AppShell>
  )
}
