import type {
  AgentId,
  AgentProposedChange,
  CalendarEventItem,
  ContextMention,
  NotificationKind,
  TaskPriority,
  ThinkingLevel,
  ViewId,
  WorkspacePattern,
  Look,
} from '../design/types'

/* Records as the vault stores them. Everything shown on screen is worked out from these in src/domain. */

export interface SpaceRecord {
  id: string
  name: string
  pattern: WorkspacePattern
  icon?: string | null
  color?: string | null
}

export interface FolderRecord {
  id: string
  spaceId: string
  parentId: string | null
  name: string
  position: number
  icon?: string | null
  color?: string | null
  card?: boolean
}

export interface AttachmentRecord {
  id: string
  name: string
  size: number
}

export interface NoteRecord {
  id: string
  spaceId: string
  position?: number | null
  folderId: string | null
  title: string
  content: string
  pinned: boolean
  trashed: boolean
  dailyDate: string | null
  createdAt: string
  updatedAt: string
  attachments: AttachmentRecord[]
}

export interface TaskRecord {
  id: string
  spaceId: string
  noteId: string | null
  /** Place among the checkbox lines of the note, null when the task is not written in it */
  position: number | null
  title: string
  priority: TaskPriority
  dueDate: string | null
  dueTime: string | null
  durationMinutes: number | null
  completed: boolean
  completedAt: string | null
}

export interface EventInput {
  id: string
  spaceId: string
  noteId: string | null
  title: string
  category: CalendarEventItem['category']
  allDay: boolean
  startDate: string
  startTime: string
  /** The last day itself for all-day events */
  endDate: string
  endTime: string
  timezone: string
  location: string | null
  notes: string | null
}

export interface EventRecord extends EventInput {
  uid: string
  rrule: string | null
  /** Local times in the preferred time zone, like 2026-12-29T09:30 */
  occurrences: { start: string; end: string }[]
}

export interface NotificationRecord {
  id: string
  kind: NotificationKind
  title: string
  detail: string
  targetView: ViewId
  targetId: string | null
  read: boolean
  snoozedUntil: string | null
  createdAt: string
}

export interface MessageRecord {
  id: string
  role: 'user' | 'assistant'
  agentId: AgentId
  content: string
  mentions: ContextMention[]
  trace: string[]
  createdAt: string
  proposals: (Omit<AgentProposedChange, 'diffBefore'> & { diffBefore: string | null })[]
}

export interface ThreadInput {
  id: string
  title: string
  agentId: AgentId
  modelId: string
  thinking: ThinkingLevel
  pinned: boolean
}

export interface ThreadRecord extends ThreadInput {
  updatedAt: string
  messages: MessageRecord[]
}

export interface AgentRecord {
  id: AgentId
  path: string | null
  version: string | null
  models: { id: string; name: string; summary: string; supportsThinking: boolean }[]
  defaultModel: string | null
  error: string | null
}

export interface SearchHitRecord {
  kind: 'note' | 'task' | 'event'
  id: string
  excerpt: string
}

export type ImportSource = 'obsidian' | 'appleNotes' | 'notion' | 'evernote' | 'bear' | 'keep' | 'files' | 'folder'

/** What a write changed. `notes` and `threads` hold only the changed ones, every other list is complete. */
export interface Changes {
  notes?: NoteRecord[]
  threads?: ThreadRecord[]
  removed?: string[]
  spaces?: SpaceRecord[]
  folders?: FolderRecord[]
  tasks?: TaskRecord[]
  events?: EventRecord[]
  notifications?: NotificationRecord[]
  settings?: Record<string, unknown>
  imported?: number
  /** Notes an earlier import had brought in already */
  skipped?: number
  /** Names of what an import could not bring in */
  leftOut?: string[]
}

export interface NewNote {
  id: string
  spaceId: string
  folderId: string | null
  title: string
  content: string
  dailyDate: string | null
}

export interface NewTask {
  id: string
  spaceId: string
  noteId: string | null
  title: string
  priority: TaskPriority
  dueDate: string | null
  dueTime: string | null
  durationMinutes: number | null
}

export type NotePatch = { pinned?: boolean; trashed?: boolean; spaceId?: string; folderId?: string | null }
export type TaskPatch = Partial<Omit<NewTask, 'id' | 'spaceId'>> & { completed?: boolean }

/** Requests that change the vault and answer with Changes. `backend/crates/core/src/request.rs` has the same list. */
export interface Writes {
  createNote: NewNote
  saveNote: { id: string; content: string }
  renameNote: { id: string; title: string }
  updateNote: { id: string; patch: NotePatch }
  purgeNote: { id: string }
  createSpace: SpaceRecord
  renameSpace: { id: string; name: string }
  deleteSpace: { id: string; into: string }
  createFolder: { id: string; spaceId: string; parentId: string | null; name: string }
  renameFolder: { id: string; name: string }
  deleteFolder: { id: string }
  moveFolder: { id: string; spaceId: string; parentId: string | null }
  arrange: { order: { kind: 'folder' | 'note'; id: string }[] }
  styleSpace: { id: string; look: Look }
  styleFolder: { id: string; look: Look }
  createTask: NewTask
  updateTask: { id: string; patch: TaskPatch }
  deleteTask: { id: string }
  saveEvent: EventInput
  deleteEvent: { id: string }
  markRead: { id: string | null; read: boolean }
  snooze: { id: string; until: string }
  savePreferences: { value: unknown }
  saveSetting: { key: string; value: unknown }
  saveThread: ThreadInput
  deleteThread: { id: string }
  resolveProposals: { messageId: string; proposalId: string | null; approve: boolean }
  addAttachment: { id: string; noteId: string; name: string; data: string }
}

export interface PromptInput {
  threadId: string
  spaceId: string
  text: string
  mentions: ContextMention[]
}

export type ClientEvent =
  | { type: 'changes'; changes: Changes }
  | { type: 'text'; threadId: string; text: string }
  | { type: 'trace'; threadId: string; step: string }
  | { type: 'quit' }

/** The only way the interface reaches data, files and agents. Dialogs that were cancelled answer null. */
export interface Client {
  /** False when there is no desktop service behind the page */
  desktop: boolean
  load(): Promise<Changes>
  write<M extends keyof Writes>(method: M, params: Writes[M]): Promise<Changes>
  search(query: string): Promise<SearchHitRecord[]>
  subscribe(listener: (event: ClientEvent) => void): () => void
  vaultPath(): Promise<string>
  importNotes(source: ImportSource, spaceId: string): Promise<Changes | null>
  exportNote(id: string): Promise<string | null>
  exportVault(): Promise<string | null>
  importIcs(spaceId: string): Promise<Changes | null>
  exportIcs(): Promise<string | null>
  /** The file as a base64 string */
  readAttachment(id: string): Promise<string>
  openAttachment(id: string): Promise<void>
  openUrl(url: string): Promise<void>
  detectAgents(): Promise<AgentRecord[]>
  chooseAgent(agent: AgentId): Promise<void>
  sendPrompt(prompt: PromptInput): Promise<void>
  stopPrompt(threadId: string): Promise<void>
  quit(): Promise<void>
}
