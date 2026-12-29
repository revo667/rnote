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
import { defaultPreferences } from '../domain/preferences'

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

/* ---- Notes whose text on screen is newer than the vault ---- */

const SAVE_DELAY = 400
const RETRY_DELAY = 3000
const unsaved = new Map<string, ReturnType<typeof setTimeout>>()

function apply(changes: Changes) {
  const { notes, threads, removed, imported: _, skipped: _skipped, leftOut: _leftOut, settings, ...lists } = changes
  set((old) => {
    const next: Partial<VaultState> = { ...lists }
    if (settings) next.settings = { ...old.settings, ...settings }
    const gone = new Set(removed)
    if (notes?.length || removed?.length) {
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
    if (threads?.length || removed?.length) {
      const ids = new Set(threads?.map((t) => t.id))
      next.threads = [...(threads ?? []), ...old.threads.filter((t) => !ids.has(t.id) && !gone.has(t.id))].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    }
    return next
  })
}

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
    else if (!waiting && !unsaved.size) set({ saving: 'saved' })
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
    if (!unsaved.size) set({ saving: 'saved' })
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
  try {
    await write('saveNote', { id, content: note.content })
  } catch (e) {
    notify(`Not saved: ${reason(e)}`)
    if (!unsaved.has(id)) unsaved.set(id, setTimeout(() => void saveNote(id), RETRY_DELAY))
  }
}

/** Saves everything typed so far. */
export async function flush() {
  await Promise.all([...unsaved.keys()].map(saveNote))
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

/** Stores a file with the note. Returns its id, or null when that failed. */
export async function attach(noteId: string, file: File): Promise<string | null> {
  if (file.size > MAX_FILE) {
    notify('Attachments can be up to 25 MB.')
    return null
  }
  const id = crypto.randomUUID()
  try {
    const data = await readBase64(file)
    return (await change('addAttachment', { id, noteId, name: file.name || 'image.png', data })) && id
  } catch (e) {
    notify(reason(e))
    return null
  }
}

const TYPES: Record<string, string> = { svg: 'image/svg+xml', jpg: 'image/jpeg' }
const urls = new Map<string, Promise<string>>()

export function attachmentUrl(id: string): Promise<string> {
  let url = urls.get(id)
  if (!url) {
    const name = get().notes.flatMap((n) => n.attachments).find((a) => a.id === id)?.name ?? ''
    const ext = name.split('.').at(-1)!.toLowerCase()
    url = client.readAttachment(id).then((data) => `data:${TYPES[ext] ?? 'image/' + ext};base64,${data}`)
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

export const deleteSpace = (id: string, into: string) => change('deleteSpace', { id, into })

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

export const createTask = (task: Omit<NewTask, 'id'>) => change('createTask', { id: crypto.randomUUID(), ...task })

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
