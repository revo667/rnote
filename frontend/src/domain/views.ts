/* Turns stored records into what the screens show. */

import type {
  AgentRecord,
  AttachmentRecord,
  EventRecord,
  FolderRecord,
  MessageRecord,
  NoteRecord,
  NotificationRecord,
  SpaceRecord,
  TaskRecord,
  ThreadRecord,
} from '../api/contracts'
import type {
  AgentId,
  AgentRuntimeInfo,
  BacklinkItem,
  CalendarEventItem,
  ChatMessage,
  ChatThread,
  ContextMention,
  FolderNode,
  NoteAttachment,
  NoteDocument,
  NotificationItem,
  Space,
  TaskItem,
} from '../design/types'
import type { RoadmapDocument } from '../features/planning/roadmap/types'
import { addDays, agoLabel, dayLabel, wallClock } from './dates'
import { around, countWords, excerptOf, findMention, linkKeys, tagsOf, taskTitle, titleKey } from './text'

export const toSpaces = (spaces: SpaceRecord[], notes: NoteRecord[]): Space[] =>
  spaces.map((s) => ({
    ...s,
    noteCount: notes.filter((n) => n.spaceId === s.id && !n.trashed).length,
  }))

export const toFolders = (folders: FolderRecord[]): FolderNode[] => folders.map(({ position, ...f }) => ({ ...f, order: position }))

function sizeLabel(size: number): string {
  if (size < 1024) return `${size} B`
  return size < 1024 * 1024 ? `${Math.round(size / 1024)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`
}

const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif|heic)$/i

export const isImage = (name: string) => IMAGE.test(name)

export const toAttachment = ({ id, name, size }: AttachmentRecord): NoteAttachment => ({
  id,
  name,
  kind: isImage(name) ? 'image' : /\.pdf$/i.test(name) ? 'pdf' : /\.(md|markdown)$/i.test(name) ? 'markdown' : 'file',
  sizeLabel: sizeLabel(size),
})

// Texts change one at a time, so the others are not read again
const textFacts = new WeakMap<NoteRecord, { tags: string[]; excerpt: string; wordCount: number }>()

function factsOf(note: NoteRecord) {
  let facts = textFacts.get(note)
  if (!facts) {
    facts = { tags: tagsOf(note.content), excerpt: excerptOf(note.content), wordCount: countWords(note.content) }
    textFacts.set(note, facts)
  }
  return facts
}

export function toNote(note: NoteRecord, timezone: string): NoteDocument {
  const facts = factsOf(note)
  return {
    ...facts,
    id: note.id,
    spaceId: note.spaceId,
    folderId: note.folderId,
    position: note.position,
    title: note.title,
    slug: note.title,
    content: note.content,
    pinned: note.pinned,
    trashed: note.trashed,
    isDaily: note.dailyDate !== null,
    dailyDate: note.dailyDate ?? undefined,
    updatedAt: note.updatedAt,
    updatedLabel: agoLabel(note.updatedAt, timezone),
    readingMinutes: Math.max(1, Math.round(facts.wordCount / 220)),
    linkedTaskIds: [],
    attachments: note.attachments.map(toAttachment),
    backlinks: [],
  }
}

/** Notes that link to this one, and notes that name it without a link */
export function backlinksOf(note: NoteRecord, notes: NoteRecord[], spaces: SpaceRecord[], timezone: string): BacklinkItem[] {
  const key = titleKey(note.title)
  const found: BacklinkItem[] = []
  for (const source of notes) {
    if (source.trashed || source.id === note.id) continue
    const linked = linkKeys(source.content).has(key)
    const at = linked ? source.content.search(linkPattern(note.title)) : findMention(source.content, note.title)?.from
    if (at === undefined) continue
    found.push({
      sourceNoteId: source.id,
      sourceTitle: source.title,
      spaceName: spaces.find((s) => s.id === source.spaceId)?.name ?? '',
      excerpt: around(source.content, Math.max(0, at)),
      linked,
      updatedLabel: agoLabel(source.updatedAt, timezone),
    })
  }
  return found
}

const linkPattern = (title: string) =>
  new RegExp('\\[\\[\\s*' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[iıİ]/gi, '[iıIİ]'), 'iu')

export function toTask(task: TaskRecord, notes: Map<string, NoteRecord>, today: string): TaskItem {
  const { dueDate, dueTime, completed } = task
  const note = task.noteId ? notes.get(task.noteId) : undefined
  const label = dueDate && dayLabel(dueDate, today)
  return {
    id: task.id,
    title: taskTitle(task.title),
    completed,
    bucket: completed ? 'completed' : !dueDate ? 'inbox' : dueDate <= today ? 'today' : 'upcoming',
    priority: task.priority,
    dueDate,
    dueLabel: label && (dueTime ? `${label} · ${dueTime}` : label),
    scheduledTime: dueTime ?? undefined,
    durationMinutes: task.durationMinutes ?? undefined,
    overdue: !completed && dueDate !== null && dueDate < today,
    linkedNoteId: note && !note.trashed ? note.id : undefined,
    linkedNoteTitle: note && !note.trashed ? note.title : undefined,
    inNote: task.position !== null,
    spaceId: task.spaceId,
    tags: tagsOf(task.title),
  }
}

/** One item for every day an event covers */
export function toEvents(events: EventRecord[], notes: Map<string, NoteRecord>): CalendarEventItem[] {
  const items: CalendarEventItem[] = []
  for (const event of events) {
    const note = event.noteId ? notes.get(event.noteId) : undefined
    for (const { start, end } of event.occurrences) {
      const [first, startTime] = start.split('T')
      const [last, endTime] = end.split('T')
      for (let day = first, n = 0; day <= last && n < 60; day = addDays(day, 1), n++) {
        // An event that ends at midnight does not touch the next day
        if (day > first && day === last && endTime === '00:00' && !event.allDay) break
        items.push({
          id: `${event.id}@${day}`,
          eventId: event.id,
          title: event.title,
          date: day,
          startTime: event.allDay || day > first ? '00:00' : startTime,
          endTime: event.allDay || day < last ? '24:00' : endTime,
          allDay: event.allDay,
          repeats: event.rrule !== null,
          timezone: event.timezone,
          location: event.location ?? undefined,
          category: event.category,
          linkedNoteId: note && !note.trashed ? note.id : undefined,
          linkedNoteTitle: note && !note.trashed ? note.title : undefined,
          spaceId: event.spaceId,
          notes: event.notes ?? undefined,
        })
      }
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
}

/** The first day and the deadline of every stage, and the milestones */
export function roadmapDates(roadmaps: RoadmapDocument[], timezone: string): CalendarEventItem[] {
  return roadmaps.flatMap((plan) => {
    const item = (key: string, date: string, title: string, category: CalendarEventItem['category']): CalendarEventItem => ({
      id: `${key}@${date}`,
      eventId: key,
      planId: plan.id,
      title,
      date,
      startTime: '00:00',
      endTime: '24:00',
      allDay: true,
      timezone,
      category,
      spaceId: plan.spaceId,
      notes: plan.title,
    })
    return [
      ...plan.stages.flatMap(({ id, title, startDate, endDate }) =>
        startDate && startDate === endDate
          ? [item(id, startDate, title, 'deadline')]
          : [startDate && item(`${id}-start`, startDate, `Start: ${title}`, 'deep-work'), endDate && item(`${id}-end`, endDate, `Due: ${title}`, 'deadline')].filter((x) => !!x),
      ),
      ...plan.milestones.map((m) => item(m.id, m.targetDate, `${m.completedAt ? '◆' : '◇'} ${m.title}`, 'deadline')),
    ]
  })
}

export const timeLabel = (event: CalendarEventItem) => (event.allDay ? 'All day' : `${event.startTime}–${event.endTime}`)

/** The next time an event takes place, or the last time it did */
export function nearestEvent(events: CalendarEventItem[], eventId: string, today: string): CalendarEventItem | undefined {
  const same = events.filter((e) => e.eventId === eventId)
  return same.find((e) => e.date >= today) ?? same.at(-1)
}

export const toNotification = (n: NotificationRecord, timezone: string): NotificationItem => ({
  id: n.id,
  kind: n.kind,
  title: n.title,
  detail: n.detail,
  timeLabel: agoLabel(n.createdAt, timezone),
  read: n.read,
  targetView: n.targetView,
  targetId: n.targetId ?? undefined,
})

export const AGENT_NAMES: Record<AgentId, string> = { claude: 'Claude Code', codex: 'Codex', agy: 'Antigravity', copilot: 'GitHub Copilot' }

export function toAgents(found: AgentRecord[] | null): AgentRuntimeInfo[] {
  return (Object.keys(AGENT_NAMES) as AgentId[]).map((id) => {
    const agent = found?.find((a) => a.id === id)
    const models = agent?.models.length ? agent.models : [{ id: 'default', name: 'CLI default', summary: 'The model set in the CLI', supportsThinking: false }]
    return {
      id,
      name: AGENT_NAMES[id],
      command: id,
      installed: Boolean(agent?.path),
      binaryPath: agent?.path ?? null,
      version: agent?.version ?? null,
      accountLabel: !found ? 'Looking for the CLI…' : (agent?.error ?? (agent?.path ? 'CLI session · Ready' : 'Not found in PATH')),
      status: agent?.path && !agent.error ? 'idle' : 'offline',
      models,
      defaultModelId: agent?.defaultModel ?? models[0].id,
    }
  })
}

// The same id "all" stands for all notes, tasks and events, lists on screen need different ones
export const showMention = (m: ContextMention): ContextMention => (m.id === 'all' ? { ...m, id: `all-${m.kind}` } : m)
export const storeMention = (m: ContextMention): ContextMention => (m.id === `all-${m.kind}` ? { ...m, id: 'all' } : m)

const toMessage = (m: MessageRecord, timezone: string): ChatMessage => ({
  id: m.id,
  role: m.role,
  author: AGENT_NAMES[m.agentId],
  timestamp: wallClock(new Date(m.createdAt), timezone).slice(11),
  content: m.content,
  mentions: m.mentions.map(showMention),
  traceSteps: m.trace,
  proposals: m.proposals.map((p) => ({ ...p, diffBefore: p.diffBefore ?? undefined })),
})

export const toThread = (t: ThreadRecord, timezone: string): ChatThread => ({
  id: t.id,
  title: t.title,
  agentId: t.agentId,
  modelId: t.modelId,
  thinking: t.thinking,
  pinned: t.pinned,
  updatedLabel: agoLabel(t.updatedAt, timezone),
  messages: t.messages.map((m) => toMessage(m, timezone)),
})
