import * as sample from '../../design/fixtures'
import type { NoteDocument } from '../../design/types'
import { addDays, daysBetween, momentOf, systemTimezone, todayIn, wallClock } from '../../domain/dates'
import { checkLine, cleanTitle, linkKeys, matchesQuery, renameLinks, taskLines, taskTitle, titleKey, excerptOf } from '../../domain/text'
import type {
  Changes,
  Client,
  ClientEvent,
  EventInput,
  EventRecord,
  FolderRecord,
  NoteRecord,
  NotificationRecord,
  RoadmapTemplateRecord,
  SpaceRecord,
  TaskRecord,
  ThreadRecord,
  Writes,
} from '../contracts'
import type { RoadmapDocument } from '../../features/planning/roadmap/types'
import { dropRows, mergeRows, noRecords, withChildren, type PlanTables, type Records, type Table } from '../../features/planning/records'

/* A small vault in memory with the design's sample data, so the interface runs with only Node.
   It follows the desktop service closely enough to click through every screen. Nothing is kept. */

const shift = daysBetween(sample.PREVIEW_DATE, todayIn(systemTimezone()))
const day = (date: string) => addDays(date, shift)
const moment = (iso: string) => day(iso.slice(0, 10)) + iso.slice(10)
const now = () => new Date().toISOString()

let zone = systemTimezone()
const listeners = new Set<(event: ClientEvent) => void>()
const files = new Map<string, string>()
const settings: Record<string, unknown> = {}

const spaces: SpaceRecord[] = sample.FIXTURE_SPACES.map(({ id, name, pattern }) => ({ id, name, pattern }))
let folders: FolderRecord[] = sample.FIXTURE_FOLDERS.map(({ order, ...f }) => ({ ...f, position: order }))
let tasks: TaskRecord[] = sample.FIXTURE_TASKS.map((t) => ({
  id: t.id,
  spaceId: t.spaceId,
  noteId: t.linkedNoteId ?? null,
  position: null,
  title: [t.title, ...t.tags.map((tag) => '#' + tag)].join(' '),
  priority: t.priority,
  dueDate: t.dueDate && day(t.dueDate),
  dueTime: t.scheduledTime ?? null,
  durationMinutes: t.durationMinutes ?? null,
  completed: t.completed,
  completedAt: t.completed ? now() : null,
}))
const toRecord = (n: NoteDocument): NoteRecord => ({
  id: n.id,
  spaceId: n.spaceId,
  folderId: n.folderId,
  title: n.title,
  content: n.content,
  pinned: n.pinned,
  trashed: n.trashed,
  dailyDate: n.dailyDate ? day(n.dailyDate) : null,
  createdAt: moment(n.updatedAt),
  updatedAt: moment(n.updatedAt),
  attachments: [],
})
let notes: NoteRecord[] = sample.FIXTURE_NOTES.map(toRecord)
let events: EventInput[] = sample.FIXTURE_EVENTS.map((e) => ({
  id: e.id,
  spaceId: e.spaceId,
  noteId: e.linkedNoteId ?? null,
  title: e.title,
  category: e.category,
  allDay: false,
  startDate: day(e.date),
  startTime: e.startTime,
  endDate: day(e.date),
  endTime: e.endTime,
  timezone: e.timezone,
  location: e.location ?? null,
  notes: e.notes ?? null,
}))
let alerts: NotificationRecord[] = sample.FIXTURE_NOTIFICATIONS.map((n, i) => ({
  id: n.id,
  kind: n.kind,
  title: n.title,
  detail: n.detail,
  targetView: n.targetView,
  targetId: n.targetId ?? null,
  read: n.read,
  snoozedUntil: null,
  createdAt: new Date(Date.now() - i * 50 * 60_000).toISOString(),
}))
let threads: ThreadRecord[] = sample.FIXTURE_THREADS.map((t) => ({
  id: t.id,
  title: t.title,
  agentId: t.agentId,
  modelId: t.modelId,
  thinking: t.thinking,
  pinned: false,
  updatedAt: now(),
  messages: t.messages.map((m) => ({
    id: m.id,
    role: m.role,
    agentId: t.agentId,
    content: m.content,
    mentions: m.mentions ?? [],
    trace: m.traceSteps ?? [],
    createdAt: momentOf(todayIn(zone), m.timestamp, zone).toISOString(),
    proposals: (m.proposals ?? []).map((p) => ({ ...p, diffBefore: p.diffBefore ?? null })),
  })),
}))

let roadmaps: RoadmapDocument[] = []
let templates: RoadmapTemplateRecord[] = []
let records = noRecords()

const note = (id: string) => {
  const found = notes.find((n) => n.id === id)
  if (!found) throw new Error('That item no longer exists.')
  return found
}
const patchNote = (id: string, fields: Partial<NoteRecord>) => {
  const next = { ...note(id), ...fields }
  notes = notes.map((n) => (n.id === id ? next : n))
  return next
}

function freeTitle(id: string, wanted: string) {
  const base = cleanTitle(wanted)
  for (let n = 1; ; n++) {
    const title = n === 1 ? base : `${base} ${n}`
    if (!notes.some((x) => x.id !== id && !x.trashed && titleKey(x.title) === titleKey(title))) return title
  }
}

function sync(noteId: string) {
  const { content, spaceId } = note(noteId)
  const old = tasks.filter((t) => t.noteId === noteId && t.position !== null)
  const loose = tasks.filter((t) => t.noteId === noteId && t.position === null)
  const lines = taskLines(content)
  const left = old.filter((t) => !lines.some((l) => l.text === t.title))
  const start = (text: string) => taskTitle(text).slice(0, 14)
  const next = lines.map((line, position): TaskRecord => {
    const same = old.find((t) => t.title === line.text) ?? (left.length ? left.shift() : loose.find((t) => start(t.title) === start(line.text)))
    const base = same ?? { id: crypto.randomUUID(), spaceId, noteId, priority: 'none', dueDate: null, dueTime: null, durationMinutes: null, completedAt: null }
    return { ...base, title: line.text, position, completed: line.done }
  })
  tasks = [...tasks.filter((t) => !old.includes(t) && !next.some((n) => n.id === t.id)), ...next]
}
notes.forEach((n) => sync(n.id))

const liveTasks = () => tasks.filter((t) => t.position === null || !notes.find((n) => n.id === t.noteId)?.trashed)

const shownEvents = (): EventRecord[] =>
  events.map((e) => {
    const local = (date: string, time: string) => (e.allDay ? `${date}T${time}` : wallClock(momentOf(date, time, e.timezone), zone))
    return { ...e, uid: e.id, rrule: null, occurrences: [{ start: local(e.startDate, e.startTime), end: local(e.endDate, e.endTime) }] }
  })

const answers: { [M in keyof Writes]: (params: Writes[M]) => Changes } = {
  createNote(n) {
    const made: NoteRecord = { ...n, title: freeTitle(n.id, n.title), pinned: false, trashed: false, createdAt: now(), updatedAt: now(), attachments: [] }
    notes = [made, ...notes]
    sync(n.id)
    return { notes: [made], tasks: liveTasks() }
  },
  saveNote({ id, content }) {
    const saved = patchNote(id, { content, updatedAt: now() })
    sync(id)
    return { notes: [saved], tasks: liveTasks() }
  },
  renameNote({ id, title }) {
    const oldKey = titleKey(note(id).title)
    const renamed = patchNote(id, { title: freeTitle(id, title), updatedAt: now() })
    const changed = notes.filter((n) => linkKeys(n.content).has(oldKey)).map((n) => patchNote(n.id, { content: renameLinks(n.content, oldKey, renamed.title) }))
    changed.forEach((n) => sync(n.id))
    return { notes: [note(id), ...changed.filter((n) => n.id !== id)], tasks: liveTasks() }
  },
  updateNote({ id, patch }) {
    const title = patch.trashed === false ? freeTitle(id, note(id).title) : note(id).title
    return { notes: [patchNote(id, { ...patch, title, ...(patch.spaceId && { position: null }) })], tasks: liveTasks() }
  },
  purgeNote({ id }) {
    notes = notes.filter((n) => n.id !== id)
    tasks = tasks.filter((t) => t.noteId !== id || t.position === null).map((t) => (t.noteId === id ? { ...t, noteId: null } : t))
    events = events.map((e) => (e.noteId === id ? { ...e, noteId: null } : e))
    return { removed: [id], tasks: liveTasks(), events: shownEvents() }
  },
  createSpace(space) {
    spaces.push(space)
    return { spaces: [...spaces] }
  },
  renameSpace({ id, name }) {
    spaces.splice(0, spaces.length, ...spaces.map((s) => (s.id === id ? { ...s, name } : s)))
    return { spaces: [...spaces] }
  },
  deleteSpace({ id, into }) {
    spaces.splice(0, spaces.length, ...spaces.filter((s) => s.id !== id))
    const move = <T extends { spaceId: string }>(item: T): T => (item.spaceId === id ? { ...item, spaceId: into } : item)
    const last = Math.max(0, ...[...folders, ...notes].filter((x) => x.spaceId === into).map((x) => x.position ?? 0)) + 1
    folders = folders.map((f) => (f.spaceId === id ? { ...f, spaceId: into, position: f.position + (f.parentId ? 0 : last) } : f))
    const moved = new Set(notes.filter((n) => n.spaceId === id).map((n) => n.id))
    notes = notes.map((n) => (moved.has(n.id) ? { ...n, spaceId: into, position: n.position && n.position + (n.folderId ? 0 : last) } : n))
    tasks = tasks.map(move)
    events = events.map(move)
    const plans = new Set(roadmaps.filter((r) => r.spaceId === id).map((r) => r.id))
    roadmaps = roadmaps.map(move)
    templates = templates.map(move)
    records = { ...records, plans: records.plans.map(move) }
    return { spaces: [...spaces], folders, notes: notes.filter((n) => moved.has(n.id)), tasks: liveTasks(), events: shownEvents(), roadmaps: roadmaps.filter((r) => plans.has(r.id)), roadmapTemplates: templates, records: { plans: records.plans } }
  },
  createFolder(f) {
    folders = [...folders, { ...f, position: Math.max(0, ...folders.map((x) => x.position)) + 1 }]
    return { folders }
  },
  renameFolder({ id, name }) {
    folders = folders.map((f) => (f.id === id ? { ...f, name } : f))
    return { folders }
  },
  deleteFolder({ id }) {
    folders = folders.filter((f) => f.id !== id)
    return { folders, notes: notes.filter((n) => n.folderId === id).map((n) => patchNote(n.id, { folderId: null })) }
  },
  moveFolder({ id, spaceId, parentId }) {
    const inside = new Set([id])
    for (const _ of folders) for (const f of folders) if (f.parentId && inside.has(f.parentId)) inside.add(f.id)
    if (parentId && inside.has(parentId)) throw new Error('A folder cannot be moved into itself.')
    const last = Math.max(...folders.map((f) => f.position)) + 1
    folders = folders.map((f) => (f.id === id ? { ...f, spaceId, parentId, position: last } : inside.has(f.id) ? { ...f, spaceId } : f))
    return { folders, notes: notes.filter((n) => n.folderId && inside.has(n.folderId)).map((n) => patchNote(n.id, { spaceId })) }
  },
  arrange({ order }) {
    const place = new Map(order.map(({ id }, i) => [id, i + 1]))
    folders = folders.map((f) => ({ ...f, position: place.get(f.id) ?? f.position }))
    return { folders, notes: order.filter((x) => x.kind === 'note').map((x) => patchNote(x.id, { position: place.get(x.id) })) }
  },
  styleSpace({ id, look: { icon, color } }) {
    spaces.splice(0, spaces.length, ...spaces.map((s) => (s.id === id ? { ...s, icon, color } : s)))
    return { spaces: [...spaces] }
  },
  styleFolder({ id, look }) {
    folders = folders.map((f) => (f.id === id ? { ...f, ...look } : f))
    return { folders }
  },
  createTask(t) {
    tasks = [...tasks, { ...t, position: null, completed: false, completedAt: null }]
    return { tasks: liveTasks() }
  },
  updateTask({ id, patch }) {
    const task = tasks.find((t) => t.id === id)
    if (!task) throw new Error('That item no longer exists.')
    if (task.noteId && task.position !== null && patch.completed !== undefined) {
      const { content } = note(task.noteId)
      patchNote(task.noteId, { content: checkLine(content, taskLines(content)[task.position].line, patch.completed), updatedAt: now() })
    }
    tasks = tasks.map((t) => (t.id === id ? { ...t, ...patch } : t))
    return { tasks: liveTasks(), notes: task.noteId ? [note(task.noteId)] : [] }
  },
  deleteTask({ id }) {
    tasks = tasks.filter((t) => t.id !== id)
    return { tasks: liveTasks() }
  },
  saveEvent(event) {
    events = [...events.filter((e) => e.id !== event.id), event]
    return { events: shownEvents() }
  },
  deleteEvent({ id }) {
    events = events.filter((e) => e.id !== id)
    return { events: shownEvents() }
  },
  saveRoadmap({ roadmap: plan }) {
    const saved = { ...plan, updatedAt: now() }
    roadmaps = [saved, ...roadmaps.filter((r) => r.id !== plan.id)]
    return { roadmaps: [saved] }
  },
  deleteRoadmap({ id }) {
    roadmaps = roadmaps.filter((r) => r.id !== id)
    return { removed: [id] }
  },
  saveRoadmapTemplate(template) {
    templates = [...templates.filter((t) => t.id !== template.id), template]
    return { roadmapTemplates: templates }
  },
  deleteRoadmapTemplate({ id }) {
    templates = templates.filter((t) => t.id !== id)
    return { roadmapTemplates: templates }
  },
  changeRecords({ save, delete: gone }) {
    const saved: Partial<Records> = {}
    const put = <T extends Table>(table: T, record: PlanTables[T]) => {
      records = { ...records, [table]: mergeRows<PlanTables[T]>(records[table], [record]) }
      Object.assign(saved, { [table]: [...(saved[table] ?? []), record] })
    }
    save.forEach(({ table, record }) => put(table, record))
    records = dropRows(records, withChildren(records, gone))
    return { records: saved, removed: gone.map((k) => k.id) }
  },
  syncNow: () => ({}),
  restoreBackup() {
    throw new Error(DESKTOP_ONLY)
  },
  resolveConflict: () => ({}),
  storeFile({ id, data }) {
    files.set(id, data)
    return {}
  },
  markRead({ id, read }) {
    alerts = alerts.map((n) => (id === null || n.id === id ? { ...n, read } : n))
    return { notifications: alerts }
  },
  snooze({ id, until }) {
    alerts = alerts.map((n) => (n.id === id ? { ...n, snoozedUntil: until, read: true } : n))
    return { notifications: alerts }
  },
  savePreferences({ value }) {
    zone = (value as { timezone?: string }).timezone ?? zone
    settings.preferences = value
    return { events: shownEvents() }
  },
  saveSetting({ key, value }) {
    settings[key] = value
    return {}
  },
  saveThread(t) {
    const old = threads.find((x) => x.id === t.id)
    const saved = { updatedAt: now(), messages: [], ...old, ...t }
    threads = [saved, ...threads.filter((x) => x.id !== t.id)]
    return { threads: [saved] }
  },
  deleteThread({ id }) {
    threads = threads.filter((t) => t.id !== id)
    return { removed: [id] }
  },
  resolveProposals({ messageId, proposalId, approve }) {
    const status = approve ? ('approved' as const) : ('dismissed' as const)
    const thread = threads.find((t) => t.messages.some((m) => m.id === messageId))
    if (!thread) throw new Error('That item no longer exists.')
    const messages = thread.messages.map((m) =>
      m.id !== messageId ? m : { ...m, proposals: m.proposals.map((p) => (p.status === 'pending' && (proposalId ?? p.id) === p.id ? { ...p, status } : p)) },
    )
    return answers.saveThread({ ...thread, messages } as ThreadRecord)
  },
  addAttachment({ id, noteId, name, data }) {
    files.set(id, data)
    return { notes: [patchNote(noteId, { attachments: [...note(noteId).attachments, { id, name, size: Math.floor(data.length * 0.75) }] })] }
  },
}

const DESKTOP_ONLY = 'This needs the desktop app.'
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const emit = (event: ClientEvent) => listeners.forEach((listener) => listener(event))
const stopped = new Set<string>()

export const mockClient: Client = {
  desktop: false,
  async load() {
    return { notes, spaces: [...spaces], folders, tasks: liveTasks(), events: shownEvents(), notifications: alerts, threads, roadmaps, roadmapTemplates: templates, records, settings, complete: true, syncRev: 0 }
  },
  async write(method, params) {
    return answers[method](params)
  },
  async search(query) {
    const hits = (kind: 'note' | 'task' | 'event', items: { id: string; title: string; body: string }[]) =>
      items.filter((i) => matchesQuery(`${i.title} ${i.body}`, query)).map((i) => ({ kind, id: i.id, excerpt: excerptOf(i.body) }))
    return [
      ...hits('note', notes.filter((n) => !n.trashed).map((n) => ({ ...n, body: n.content }))),
      ...hits('task', liveTasks().map((t) => ({ ...t, body: '' }))),
      ...hits('event', events.map((e) => ({ ...e, body: e.notes ?? '' }))),
    ]
  },
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  vaultPath: async () => 'In memory (browser preview)',
  importNotes: () => Promise.reject(new Error(DESKTOP_ONLY)),
  exportNote: () => Promise.reject(new Error(DESKTOP_ONLY)),
  exportVault: () => Promise.reject(new Error(DESKTOP_ONLY)),
  importIcs: () => Promise.reject(new Error(DESKTOP_ONLY)),
  exportIcs: () => Promise.reject(new Error(DESKTOP_ONLY)),
  syncState: async () => ({
    config: {
      auto: false,
      contents: { notes: true, tasks: true, calendar: true, planning: true, attachments: true, preferences: false, ai: false },
      spaces: null,
      deviceName: 'Browser preview',
    },
    targets: [],
    conflicts: [],
    providers: [
      { id: 'icloud', name: 'iCloud Drive', path: null },
      { id: 'google', name: 'Google Drive', path: null },
      { id: 'proton', name: 'Proton Drive', path: null },
      { id: 'folder', name: 'Custom Folder', path: null },
    ],
  }),
  changeSync: () => Promise.reject(new Error(DESKTOP_ONLY)),
  backups: async () => [],
  chooseFolder: () => Promise.reject(new Error(DESKTOP_ONLY)),
  readAttachment: async (id) => files.get(id) ?? '',
  openAttachment: () => Promise.reject(new Error(DESKTOP_ONLY)),
  openUrl: async (url) => void window.open(url, '_blank', 'noopener'),
  detectAgents: async () =>
    sample.FIXTURE_AGENTS.map((a) => ({
      id: a.id,
      path: a.binaryPath,
      version: a.version,
      models: a.installed ? a.models : [],
      defaultModel: a.installed ? a.defaultModelId : null,
      error: null,
    })),
  chooseAgent: () => Promise.reject(new Error(DESKTOP_ONLY)),
  async sendPrompt({ threadId, text, mentions }) {
    const thread = () => threads.find((t) => t.id === threadId)!
    const say = (role: 'user' | 'assistant', content: string) => {
      const { agentId, messages, title } = thread()
      const message = { id: crypto.randomUUID(), role, agentId, content, mentions: role === 'user' ? mentions : [], trace: [], createdAt: now(), proposals: [] }
      emit({ type: 'changes', changes: answers.saveThread({ ...thread(), title: messages.length ? title : text.slice(0, 48), messages: [...messages, message] } as ThreadRecord) })
    }
    stopped.delete(threadId)
    say('user', text)
    const words = 'This is the browser preview, so no agent was started. **Open the desktop app** to talk to the CLI agents on your computer.'.split(' ')
    let answer = ''
    for (const word of words) {
      if (stopped.has(threadId)) break
      await wait(40)
      answer += (answer && ' ') + word
      emit({ type: 'text', threadId, text: answer })
    }
    say('assistant', answer || 'Stopped.')
  },
  stopPrompt: async (threadId) => void stopped.add(threadId),
  quit: async () => {},
}
