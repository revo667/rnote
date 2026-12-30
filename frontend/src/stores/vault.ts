import { create } from 'zustand'
import { client } from '../api/client'
import type {
  AgentRecord,
  Changes,
  EventInput,
  EventRecord,
  FolderRecord,
  ImportSource,
  NewTask,
  NotePatch,
  NoteRecord,
  NotificationRecord,
  RoadmapTemplateRecord,
  SearchHitRecord,
  SpaceRecord,
  TaskPatch,
  TaskRecord,
  ThreadInput,
  ThreadRecord,
  Writes,
} from '../api/contracts'
import type { TreeItem, TreePlace } from '../domain/tree'
import type { AgentId, ContextMention, Look, UserPreferences } from '../design/types'
import type { RoadmapDocument, RoadmapTemplate } from '../features/planning/roadmap/types'
import { defaultPreferences } from '../domain/preferences'
import { TABLES, dropRows, mergeRows, noRecords, withChildren, type PlanTables, type RecordChange, type RecordKey, type Records, type Table } from '../features/planning/records'

export interface VaultState {
  status: 'loading' | 'ready' | 'error'
  error: string
  notes: NoteRecord[]
  spaces: SpaceRecord[]
  folders: FolderRecord[]
  tasks: TaskRecord[]
  events: EventRecord[]
  notifications: NotificationRecord[]
  threads: ThreadRecord[]
  roadmaps: RoadmapDocument[]
  roadmapTemplates: RoadmapTemplateRecord[]
  /** Rows of the other plans */
  records: Records
  /** The last sync whose changes are on screen */
  syncRev: number
  settings: Record<string, unknown>
  preferences: UserPreferences
  /** Null until the CLIs have been looked for */
  agents: AgentRecord[] | null
  /** Answers that are still being written, by chat */
  running: Record<string, { text: string; trace: string[] }>
  saving: 'saved' | 'saving' | 'failed'
  notice: string
}

export const useVault = create<VaultState>(() => ({
  status: 'loading',
  error: '',
  notes: [],
  spaces: [],
  folders: [],
  tasks: [],
  events: [],
  notifications: [],
  threads: [],
  roadmaps: [],
  roadmapTemplates: [],
  records: noRecords(),
  syncRev: 0,
  settings: {},
  preferences: defaultPreferences(),
  agents: null,
  running: {},
  saving: 'saved',
  notice: '',
}))

const { getState: get, setState: set } = useVault
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e))

export const notify = (notice: string) => set({ notice })

/* ---- Notes, roadmaps and records that are newer on screen than in the vault ---- */

const SAVE_DELAY = 400
const RETRY_DELAY = 3000
const unsaved = new Map<string, ReturnType<typeof setTimeout>>()
const unsavedPlans = new Map<string, ReturnType<typeof setTimeout>>()
const unsavedRows = new Map<string, RecordKey>()
let rowTimer: ReturnType<typeof setTimeout> | undefined
const allSaved = () => !unsaved.size && !unsavedPlans.size && !unsavedRows.size

/** The sync on screen when an edit began. The vault keeps a newer version from another device beside ours. */
const began = new Map<string, number>()
const begin = (id: string) => void (began.has(id) || began.set(id, get().syncRev))
function takeRev(id: string) {
  const rev = began.get(id) ?? null
  began.delete(id)
  return rev
}

function apply(changes: Changes) {
  const { notes, threads, roadmaps, records, removed, complete, imported: _, skipped: _skipped, leftOut: _leftOut, settings, ...lists } = changes
  set((shown) => {
    // What a complete answer does not have is gone
    const old = complete ? { ...shown, notes: keep(shown.notes, unsaved, notes), roadmaps: keep(shown.roadmaps, unsavedPlans, roadmaps), threads: [], records: unsavedOnly(shown.records) } : shown
    const next: Partial<VaultState> = { ...lists }
    if (settings) {
      next.settings = { ...old.settings, ...settings }
      const preferences = settings.preferences as Partial<UserPreferences> | undefined
      if (preferences) next.preferences = { ...old.preferences, ...preferences, vaultPath: old.preferences.vaultPath }
    }
    const gone = new Set(removed)
    if (complete || notes?.length || removed?.length) {
      const fresh = new Map(notes?.map((n) => [n.id, n]))
      const merge = (n: NoteRecord) => {
        const found = fresh.get(n.id)
        fresh.delete(n.id)
        if (!found) return n
        return unsaved.has(n.id) ? { ...found, content: n.content } : found
      }
      const kept = old.notes.filter((n) => !gone.has(n.id)).map(merge)
      next.notes = [...fresh.values(), ...kept].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    }
    if (complete || threads?.length || removed?.length) {
      const ids = new Set(threads?.map((t) => t.id))
      next.threads = [...(threads ?? []), ...old.threads.filter((t) => !ids.has(t.id) && !gone.has(t.id))].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    }
    if (complete || roadmaps?.length || removed?.length) {
      const fresh = (roadmaps ?? []).filter((r) => !unsavedPlans.has(r.id))
      const ids = new Set(fresh.map((r) => r.id))
      next.roadmaps = [...fresh, ...old.roadmaps.filter((r) => !ids.has(r.id) && !gone.has(r.id))].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    }
    if (complete || records || removed?.length) {
      const rows: Records = { ...old.records }
      const merge = <T extends Table>(table: T) => {
        const fresh = (records?.[table] ?? []).filter((r) => !unsavedRows.has(`${table}/${r.id}`)) as PlanTables[T][]
        const kept = gone.size ? (old.records[table] as PlanTables[T][]).filter((r) => !gone.has(r.id) || unsavedRows.has(`${table}/${r.id}`)) : old.records[table]
        if (fresh.length || kept.length !== old.records[table].length) Object.assign(rows, { [table]: mergeRows<PlanTables[T]>(kept, fresh) })
      }
      TABLES.forEach(merge)
      next.records = rows
    }
    return next
  })
}

const keep = <T extends { id: string }>(items: T[], open: Map<string, unknown>, fresh: T[] = []) => {
  const known = new Set(fresh.map((x) => x.id))
  return items.filter((x) => open.has(x.id) && known.has(x.id))
}

const unsavedOnly = (records: Records) =>
  Object.fromEntries(TABLES.map((table) => [table, records[table].filter((r) => unsavedRows.has(`${table}/${r.id}`))])) as unknown as Records

/* ---- One request at a time, in the order they were made ---- */

let queue: Promise<unknown> = Promise.resolve()
let waiting = 0

function enqueue<T>(job: () => Promise<T>): Promise<T> {
  waiting++
  if (get().saving !== 'failed') set({ saving: 'saving' })
  const run = queue.then(job)
  queue = run.catch(() => {})
  const settle = (ok: boolean) => {
    waiting--
    if (!ok) set({ saving: 'failed' })
    else if (!waiting && allSaved()) set({ saving: 'saved' })
  }
  void run.then(() => settle(true), () => settle(false))
  return run
}

const write = <M extends keyof Writes>(method: M, params: Writes[M]) =>
  enqueue(async () => {
    const changes = await client.write(method, params)
    apply(changes)
    return changes
  })

/** For changes that were not shown early. A failure is told and the screen stays as it was. */
async function change<M extends keyof Writes>(method: M, params: Writes[M]): Promise<Changes | null> {
  try {
    return await write(method, params)
  } catch (e) {
    notify(reason(e))
    if (allSaved()) set({ saving: 'saved' })
    return null
  }
}

/** For changes that were already shown. After a failure the vault's own state is shown again. */
async function confirm<M extends keyof Writes>(method: M, params: Writes[M]) {
  if (await change(method, params)) return
  await enqueue(client.load).then(apply, () => {})
}

async function saveNote(id: string) {
  clearTimeout(unsaved.get(id))
  unsaved.delete(id)
  const note = get().notes.find((n) => n.id === id)
  if (!note) return
  const rev = takeRev(id)
  try {
    await write('saveNote', { id, content: note.content, rev })
  } catch (e) {
    if (rev !== null) began.set(id, rev)
    notify(`Not saved: ${reason(e)}`)
    if (!unsaved.has(id)) unsaved.set(id, setTimeout(() => void saveNote(id), RETRY_DELAY))
  }
}

async function savePlan(id: string) {
  clearTimeout(unsavedPlans.get(id))
  unsavedPlans.delete(id)
  const plan = get().roadmaps.find((r) => r.id === id)
  if (!plan) return
  const rev = takeRev(id)
  try {
    await write('saveRoadmap', { roadmap: plan, rev })
  } catch (e) {
    if (rev !== null) began.set(id, rev)
    notify(`Not saved: ${reason(e)}`)
    if (!unsavedPlans.has(id)) unsavedPlans.set(id, setTimeout(() => void savePlan(id), RETRY_DELAY))
  }
}

async function saveRows() {
  clearTimeout(rowTimer)
  const keys = [...unsavedRows.values()]
  if (!keys.length) return
  unsavedRows.clear()
  const { records } = get()
  const save = keys
    .sort((a, b) => TABLES.indexOf(a.table) - TABLES.indexOf(b.table))
    .flatMap(({ table, id }) => {
      const record = records[table].find((r) => r.id === id)
      return record ? [{ table, record, rev: takeRev(id) } as RecordChange & { rev: number | null }] : []
    })
  if (!save.length) return
  try {
    await write('changeRecords', { save, delete: [] })
  } catch (e) {
    notify(`Not saved: ${reason(e)}`)
    for (const { table, record, rev } of save) {
      const key = `${table}/${record.id}`
      // One that was deleted meanwhile is not tried again
      if (!get().records[table].some((r) => r.id === record.id)) continue
      if (!unsavedRows.has(key)) unsavedRows.set(key, { table, id: record.id })
      if (rev !== null) began.set(record.id, rev)
    }
    clearTimeout(rowTimer)
    rowTimer = setTimeout(() => void saveRows(), RETRY_DELAY)
  }
}

/** Saves everything typed so far. */
export async function flush() {
  await Promise.all([
    saveRows(),
    ...[...unsaved.keys()].map(saveNote), ...[...unsavedPlans.keys()].map(savePlan),
  ])
  flushSettings()
  await queue
}

/* ---- Settings that change often, such as panel widths ---- */

const lateSettings = new Map<string, unknown>()
let settingsTimer: ReturnType<typeof setTimeout> | undefined

function flushSettings() {
  clearTimeout(settingsTimer)
  for (const [key, value] of lateSettings) void change('saveSetting', { key, value })
  lateSettings.clear()
}

export function saveSetting(key: string, value: unknown) {
  set((s) => ({ settings: { ...s.settings, [key]: value } }))
  lateSettings.set(key, value)
  clearTimeout(settingsTimer)
  settingsTimer = setTimeout(flushSettings, 500)
}

/* ---- Notes ---- */

const localNote = (id: string, fields: Partial<NoteRecord>) => set((s) => ({ notes: s.notes.map((n) => (n.id === id ? { ...n, ...fields } : n)) }))

export function createNote(note: { spaceId: string; folderId?: string | null; title?: string; content?: string; dailyDate?: string }): string {
  const id = crypto.randomUUID()
  const made = { id, spaceId: note.spaceId, folderId: note.folderId ?? null, title: note.title ?? 'Untitled', content: note.content ?? '', dailyDate: note.dailyDate ?? null }
  const now = new Date().toISOString()
  set((s) => ({ notes: [{ ...made, pinned: false, trashed: false, createdAt: now, updatedAt: now, attachments: [] }, ...s.notes] }))
  void change('createNote', made).then((done) => {
    if (!done) set((s) => ({ notes: s.notes.filter((n) => n.id !== id) }))
  })
  return id
}

export function editNote(id: string, content: string) {
  if (get().notes.find((n) => n.id === id)?.content === content) return
  begin(id)
  localNote(id, { content })
  clearTimeout(unsaved.get(id))
  unsaved.set(id, setTimeout(() => void saveNote(id), SAVE_DELAY))
  if (get().saving === 'saved') set({ saving: 'saving' })
}

/** The daily note comes into being with its first text. */
export function dailyNote(day: string, content?: string): string {
  const { notes, folders, spaces } = get()
  const found = notes.find((n) => n.dailyDate === day && !n.trashed)
  if (found) {
    if (content !== undefined) editNote(found.id, content)
    return found.id
  }
  const folder = folders.find((f) => f.id === 'folder-daily')
  return createNote({ spaceId: folder?.spaceId ?? spaces[0].id, folderId: folder?.id, title: day, content, dailyDate: day })
}

export async function renameNote(id: string, title: string) {
  if (!title.trim() || get().notes.find((n) => n.id === id)?.title === title.trim()) return
  // Links are rewritten in the vault, so it needs the newest text of every note
  await flush()
  await change('renameNote', { id, title })
}

export function updateNote(id: string, patch: NotePatch) {
  localNote(id, patch)
  void confirm('updateNote', { id, patch })
}

export const purgeNote = (id: string) => change('purgeNote', { id })

const readBase64 = (file: File) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done((reader.result as string).split(',')[1] ?? '')
    reader.onerror = () => fail(reader.error)
    reader.readAsDataURL(file)
  })

const MAX_FILE = 25 * 1024 * 1024

/** Returns the id of the new file, or null when that failed. */
async function sendFile(file: File, send: (id: string, data: string) => Promise<Changes | null>): Promise<string | null> {
  if (file.size > MAX_FILE) {
    notify('Attachments can be up to 25 MB.')
    return null
  }
  const id = crypto.randomUUID()
  try {
    return (await send(id, await readBase64(file))) && id
  } catch (e) {
    notify(reason(e))
    return null
  }
}

/** Stores a file with the note. */
export const attach = (noteId: string, file: File) => sendFile(file, (id, data) => change('addAttachment', { id, noteId, name: file.name || 'image.png', data }))

/** Stores a file that a stage of a roadmap will name. */
export const storeFile = (file: File) => sendFile(file, (id, data) => change('storeFile', { id, data }))

const TYPES: Record<string, string> = { svg: 'image/svg+xml', jpg: 'image/jpeg' }
const STARTS = [['/9j/', 'image/jpeg'], ['UklGR', 'image/webp'], ['R0lGOD', 'image/gif'], ['PHN2Zy', 'image/svg+xml']]
const urls = new Map<string, Promise<string>>()

export function attachmentUrl(id: string): Promise<string> {
  let url = urls.get(id)
  if (!url) {
    const name = get().notes.flatMap((n) => n.attachments).find((a) => a.id === id)?.name
    const ext = name?.split('.').at(-1)!.toLowerCase()
    // The cover of a book has no name, but its first bytes tell what it is
    const typeOf = (data: string) => (ext ? (TYPES[ext] ?? 'image/' + ext) : (STARTS.find(([start]) => data.startsWith(start))?.[1] ?? 'image/png'))
    url = client.readAttachment(id).then((data) => `data:${typeOf(data)};base64,${data}`)
    url.catch(() => urls.delete(id))
    urls.set(id, url)
  }
  return url
}

/* ---- Spaces, folders, tasks, events ---- */

/** Saves name and look together. A new one gets its id here. */
export function saveSpace(id: string | null, name: string, look: Look, pattern: SpaceRecord['pattern']) {
  const known = get().spaces.find((s) => s.id === id)
  const key = known?.id ?? crypto.randomUUID()
  if (!known) void change('createSpace', { id: key, name, pattern })
  else if (known.name !== name) void change('renameSpace', { id: key, name })
  void change('styleSpace', { id: key, look })
}

export async function deleteSpace(id: string, into: string) {
  // A roadmap is saved with its space, which is about to go
  await flush()
  await change('deleteSpace', { id, into })
}

export function saveFolder(id: string | null, { spaceId, folderId }: TreePlace, name: string, look: Look) {
  const known = get().folders.find((f) => f.id === id)
  const key = known?.id ?? crypto.randomUUID()
  if (!known) void change('createFolder', { id: key, spaceId, parentId: folderId, name })
  else if (known.name !== name) void change('renameFolder', { id: key, name })
  void change('styleFolder', { id: key, look })
}

export const moveFolder = (id: string, spaceId: string, parentId: string | null) => change('moveFolder', { id, spaceId, parentId })
/** Moves the items that come from elsewhere */
export function moveItems(items: TreeItem[], to: TreePlace) {
  const { notes, folders } = get()
  for (const { kind, id } of items) {
    if (kind === 'note') {
      const note = notes.find((n) => n.id === id)
      if (note && (note.spaceId !== to.spaceId || note.folderId !== to.folderId)) updateNote(id, { spaceId: to.spaceId, folderId: to.folderId })
    } else {
      const folder = folders.find((f) => f.id === id)
      if (folder && (folder.spaceId !== to.spaceId || folder.parentId !== to.folderId)) void moveFolder(id, to.spaceId, to.folderId)
    }
  }
}
/** Moves the items, then puts them and their neighbours in order */
export function arrange(items: TreeItem[], to: TreePlace, order: TreeItem[]) {
  moveItems(items, to)
  void change('arrange', { order: order as { kind: 'folder' | 'note'; id: string }[] })
}
export const deleteFolder = (id: string) => change('deleteFolder', { id })

export async function createTask(task: Omit<NewTask, 'id'>): Promise<string | null> {
  const id = crypto.randomUUID()
  return (await change('createTask', { ...task, id })) && id
}

export async function updateTask(id: string, patch: TaskPatch) {
  const task = get().tasks.find((t) => t.id === id)
  if (!task) return
  set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
  // The checkbox line is changed in the stored text, which has to be the newest
  if (task.noteId && unsaved.has(task.noteId)) await saveNote(task.noteId)
  await confirm('updateTask', { id, patch })
}

export const toggleTask = (id: string) => void updateTask(id, { completed: !get().tasks.find((t) => t.id === id)?.completed })
export const deleteTask = (id: string) => change('deleteTask', { id })

export const saveEvent = (event: Omit<EventInput, 'id'> & { id?: string }) => change('saveEvent', { ...event, id: event.id ?? crypto.randomUUID() })
export const deleteEvent = (id: string) => change('deleteEvent', { id })

/* ---- Roadmaps ---- */

/** Shows the roadmap at once and saves it a moment later. */
export function editRoadmap(plan: RoadmapDocument) {
  begin(plan.id)
  set((s) => ({ roadmaps: [plan, ...s.roadmaps.filter((r) => r.id !== plan.id)] }))
  clearTimeout(unsavedPlans.get(plan.id))
  unsavedPlans.set(plan.id, setTimeout(() => void savePlan(plan.id), SAVE_DELAY))
  if (get().saving === 'saved') set({ saving: 'saving' })
}

export function deleteRoadmap(id: string) {
  clearTimeout(unsavedPlans.get(id))
  unsavedPlans.delete(id)
  return change('deleteRoadmap', { id })
}

export const saveRoadmapTemplate = (spaceId: string, template: RoadmapTemplate) => change('saveRoadmapTemplate', { id: template.id, spaceId, template })
export const deleteRoadmapTemplate = (id: string) => change('deleteRoadmapTemplate', { id })

/* ---- Records of the other plans ---- */

/** Shows the rows at once and saves them a moment later. */
export function putRecords<T extends Table>(table: T, rows: PlanTables[T][]) {
  if (!rows.length) return
  for (const { id } of rows) {
    begin(id)
    unsavedRows.set(`${table}/${id}`, { table, id })
  }
  set((s) => ({ records: { ...s.records, [table]: mergeRows<PlanTables[T]>(s.records[table], rows) } }))
  clearTimeout(rowTimer)
  rowTimer = setTimeout(() => void saveRows(), SAVE_DELAY)
  if (get().saving === 'saved') set({ saving: 'saving' })
}

export const putRecord = <T extends Table>(table: T, row: PlanTables[T]) => putRecords(table, [row])

/** Changes a row as it is now. */
export function patchRecord<T extends Table>(table: T, id: string, fields: Partial<PlanTables[T]>) {
  const row = (get().records[table] as PlanTables[T][]).find((r) => r.id === id)
  if (row) putRecord(table, { ...row, ...fields })
}

/** Deletes rows with everything that belongs to them. */
export async function deleteRecords(keys: RecordKey[]) {
  const all = withChildren(get().records, keys)
  for (const { table, id } of all) {
    unsavedRows.delete(`${table}/${id}`)
    began.delete(id)
  }
  set((s) => ({ records: dropRows(s.records, all) }))
  // Rows that are not stored yet must not come after the deletion
  await saveRows()
  await confirm('changeRecords', { save: [], delete: keys })
}

/* ---- Sync ---- */

/** Everything on screen has to be in the vault before it is compared or replaced. */
export async function runSync<M extends 'syncNow' | 'restoreBackup' | 'resolveConflict'>(method: M, params: Writes[M]) {
  await flush()
  return change(method, params)
}

export const search = (query: string): Promise<SearchHitRecord[]> => client.search(query)

/* ---- Notifications and preferences ---- */

export const markRead = (id: string | null, read: boolean) => void change('markRead', { id, read })
export const snooze = (id: string, until: Date) => void change('snooze', { id, until: until.toISOString() })

export function setPreferences(patch: Partial<UserPreferences>) {
  const preferences = { ...get().preferences, ...patch }
  set({ preferences })
  void change('savePreferences', { value: preferences })
}

/* ---- Files ---- */

/** Runs a dialog. `done` words the result, a cancelled dialog says nothing. */
async function transfer<T>(job: () => Promise<T | null>, done: (result: T) => string) {
  try {
    await flush()
    const result = await job()
    if (result !== null) notify(done(result))
  } catch (e) {
    notify(reason(e))
  }
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

export interface ImportResult {
  text: string
  failed?: boolean
  leftOut: string[]
}

/** Answers with what happened, or null when the dialog was cancelled */
export async function importNotes(source: ImportSource, spaceId: string): Promise<ImportResult | null> {
  try {
    await flush()
    const changes = await client.importNotes(source, spaceId)
    if (!changes) return null
    apply(changes)
    const { imported = 0, skipped = 0, leftOut = [] } = changes
    const text = !imported && !skipped ? 'No notes found' : [`${count(imported, 'note')} imported`, skipped && `${skipped} already here`].filter(Boolean).join(' · ')
    return { text, leftOut }
  } catch (e) {
    return { text: reason(e), failed: true, leftOut: [] }
  }
}

export const importIcs = (spaceId: string) =>
  transfer(
    () => client.importIcs(spaceId),
    (changes) => {
      apply(changes)
      return changes.imported ? `Imported ${count(changes.imported, 'event')}` : 'Found no events to import'
    },
  )
export const exportNote = (id: string) => transfer(() => client.exportNote(id), (path) => `Exported to ${path}`)
export const exportVault = () => transfer(client.exportVault, (text) => `Exported ${text}`)
export const exportIcs = () => transfer(client.exportIcs, (path) => `Exported to ${path}`)
export const openAttachment = (id: string) => client.openAttachment(id).catch((e) => notify(reason(e)))
export const openUrl = (url: string) => client.openUrl(url).catch((e) => notify(reason(e)))

/* ---- Agents ---- */

export async function detectAgents() {
  try {
    set({ agents: await client.detectAgents() })
  } catch (e) {
    set({ agents: [] })
    notify(reason(e))
  }
}

export async function chooseAgent(agent: AgentId) {
  try {
    await client.chooseAgent(agent)
    await detectAgents()
  } catch (e) {
    notify(reason(e))
  }
}

export function saveThread(thread: ThreadInput) {
  const { id, title, agentId, modelId, thinking, pinned } = thread
  const fields = { id, title, agentId, modelId, thinking, pinned }
  set((s) => ({ threads: s.threads.map((t) => (t.id === id ? { ...t, ...fields } : t)) }))
  return change('saveThread', fields)
}

export const deleteThread = (id: string) => change('deleteThread', { id })

export async function sendPrompt(thread: ThreadInput, spaceId: string, text: string, mentions: ContextMention[]) {
  if (get().running[thread.id]) return
  set((s) => ({ running: { ...s.running, [thread.id]: { text: '', trace: [] } } }))
  try {
    // The agent reads the vault, not the screen
    await flush()
    if (await saveThread(thread)) await client.sendPrompt({ threadId: thread.id, spaceId, text, mentions })
  } catch (e) {
    notify(reason(e))
  } finally {
    set((s) => {
      const { [thread.id]: _, ...running } = s.running
      return { running }
    })
  }
}

export const stopPrompt = (threadId: string) => void client.stopPrompt(threadId)

export async function resolveProposals(messageId: string, proposalId: string | null, approve: boolean) {
  await flush()
  await change('resolveProposals', { messageId, proposalId, approve })
}

/* ---- Start and end ---- */

client.subscribe((event) => {
  if (event.type === 'changes') return apply(event.changes)
  if (event.type === 'sync') return
  if (event.type === 'quit') return void flush().finally(client.quit)
  set((s) => {
    const now = s.running[event.threadId]
    if (!now) return s
    const next = event.type === 'text' ? { ...now, text: event.text } : { ...now, trace: [...now.trace, event.step] }
    return { running: { ...s.running, [event.threadId]: next } }
  })
})

window.addEventListener('blur', () => void flush())

export async function load() {
  set({ status: 'loading', error: '' })
  try {
    const [changes, vaultPath] = await Promise.all([client.load(), client.vaultPath()])
    const stored = changes.settings?.preferences as Partial<UserPreferences> | undefined
    const preferences = { ...defaultPreferences(), ...stored, vaultPath }
    apply(changes)
    set({ preferences })
    // The first start keeps the system's time zone, reminders need it in the vault
    if (!stored) await write('savePreferences', { value: preferences })
    set({ status: 'ready' })
    void detectAgents()
  } catch (e) {
    set({ status: 'error', error: reason(e) })
  }
}
