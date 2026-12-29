import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { EventRecord, NoteRecord, SpaceRecord, TaskRecord } from '../api/contracts.ts'

// Vite modules use extensionless relative imports; resolve .ts in Node's test runner
registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !specifier.endsWith('.ts') && context.parentURL) {
      const candidate = new URL(specifier + '.ts', context.parentURL)
      if (existsSync(fileURLToPath(candidate))) return { url: pathToFileURL(fileURLToPath(candidate)).href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const views = await import('./views.ts')

const SPACES: SpaceRecord[] = [
  { id: 'space-personal', name: 'Personal', pattern: 'orbit' },
  { id: 'space-work', name: 'Work', pattern: 'grid' },
]

const note = (overrides: Partial<NoteRecord> & { id: string; title: string }): NoteRecord => ({
  spaceId: 'space-work',
  folderId: null,
  content: '',
  pinned: false,
  trashed: false,
  dailyDate: null,
  createdAt: '2026-12-29T10:00:00.000Z',
  updatedAt: '2026-12-29T10:00:00.000Z',
  attachments: [],
  ...overrides,
})

test('toSpaces excludes trashed notes from counts', () => {
  const list = views.toSpaces(SPACES, [
    note({ id: '1', spaceId: 'space-work', title: 'A' }),
    note({ id: '2', spaceId: 'space-work', title: 'B', trashed: true }),
    note({ id: '3', spaceId: 'space-personal', title: 'C' }),
  ])
  assert.deepEqual(
    list.map((s) => [s.id, s.noteCount]),
    [
      ['space-personal', 1],
      ['space-work', 1],
    ],
  )
})

test('backlinksOf distinguishes linked and unlinked mentions with Turkish folding', () => {
  const target = note({ id: 't', title: 'Işık Planı', content: 'ana not' })
  const linked = note({ id: 'a', title: 'Bağlı', content: 'Detay [[ışık planı|plan]] burada.' })
  const unlinked = note({ id: 'b', title: 'Bağsız', content: 'Bugün isik plani üzerine düşündüm.' })
  const trashed = note({ id: 'c', title: 'Çöp', content: '[[Işık Planı]]', trashed: true })

  const found = views.backlinksOf(target, [target, linked, unlinked, trashed], SPACES, 'Europe/Istanbul')
  assert.equal(found.length, 2)
  assert.equal(found.find((b) => b.sourceNoteId === 'a')?.linked, true)
  assert.equal(found.find((b) => b.sourceNoteId === 'b')?.linked, false)
})

test('toTask assigns buckets, overdue state and hides trashed linked notes', () => {
  const live = note({ id: 'n1', title: 'Canlı' })
  const trashed = note({ id: 'n2', title: 'Silinmiş', trashed: true })
  const map = new Map([live, trashed].map((n) => [n.id, n]))
  const base: TaskRecord = {
    id: 't1',
    spaceId: 'space-work',
    noteId: 'n1',
    position: 0,
    title: 'Görev #iş',
    priority: 'high',
    dueDate: null,
    dueTime: null,
    durationMinutes: null,
    completed: false,
    completedAt: null,
  }
  const inbox = views.toTask(base, map, '2026-12-29')
  assert.equal(inbox.bucket, 'inbox')
  assert.equal(inbox.overdue, false)
  assert.equal(inbox.inNote, true)
  assert.equal(inbox.linkedNoteTitle, 'Canlı')
  assert.deepEqual(inbox.tags, ['iş'])

  const overdue = views.toTask({ ...base, id: 't2', dueDate: '2026-12-28', noteId: 'n2', position: null }, map, '2026-12-29')
  assert.equal(overdue.bucket, 'today')
  assert.equal(overdue.overdue, true)
  assert.equal(overdue.linkedNoteId, undefined)
  assert.equal(overdue.inNote, false)

  const upcoming = views.toTask({ ...base, id: 't3', dueDate: '2026-12-30', dueTime: '14:00' }, map, '2026-12-29')
  assert.equal(upcoming.bucket, 'upcoming')
  assert.equal(upcoming.dueLabel, 'Tomorrow · 14:00')

  const done = views.toTask({ ...base, id: 't4', dueDate: '2026-12-20', completed: true }, map, '2026-12-29')
  assert.equal(done.bucket, 'completed')
  assert.equal(done.overdue, false)
})

test('toEvents expands multi-day events and does not spill midnight end into next day', () => {
  const events: EventRecord[] = [
    {
      id: 'e1',
      uid: 'e1@rnote',
      spaceId: 'space-work',
      noteId: null,
      title: 'Gece biten',
      category: 'meeting',
      allDay: false,
      startDate: '2026-12-29',
      startTime: '22:00',
      endDate: '2026-12-30',
      endTime: '00:00',
      timezone: 'Europe/Istanbul',
      location: null,
      notes: null,
      rrule: null,
      occurrences: [{ start: '2026-12-29T22:00', end: '2026-12-30T00:00' }],
    },
    {
      id: 'e2',
      uid: 'e2@rnote',
      spaceId: 'space-work',
      noteId: null,
      title: 'İki günlük',
      category: 'personal',
      allDay: true,
      startDate: '2026-12-29',
      startTime: '00:00',
      endDate: '2026-12-30',
      endTime: '00:00',
      timezone: 'Europe/Istanbul',
      location: null,
      notes: null,
      rrule: null,
      occurrences: [{ start: '2026-12-29T00:00', end: '2026-12-30T00:00' }],
    },
  ]
  const items = views.toEvents(events, new Map())
  assert.deepEqual(
    items.filter((i) => i.eventId === 'e1').map((i) => [i.date, i.startTime, i.endTime]),
    [['2026-12-29', '22:00', '24:00']],
  )
  assert.deepEqual(
    items.filter((i) => i.eventId === 'e2').map((i) => i.date),
    ['2026-12-29', '2026-12-30'],
  )
  assert.equal(views.nearestEvent(items, 'e2', '2026-12-30')?.date, '2026-12-30')
})

test('toAgents and mention conversion handle all states', () => {
  const loading = views.toAgents(null)
  assert.equal(loading.length, 4)
  assert.ok(loading.every((a) => !a.installed && a.accountLabel.includes('Looking')))

  const detected = views.toAgents([
    { id: 'claude', path: '/usr/local/bin/claude', version: '2.0', models: [{ id: 'opus', name: 'Opus', summary: '', supportsThinking: true }], defaultModel: 'opus', error: null },
    { id: 'codex', path: '/usr/local/bin/codex', version: '1.0', models: [], defaultModel: null, error: 'Not logged in' },
  ])
  assert.equal(detected.find((a) => a.id === 'claude')?.status, 'idle')
  assert.equal(detected.find((a) => a.id === 'codex')?.status, 'offline')
  assert.equal(detected.find((a) => a.id === 'agy')?.installed, false)

  const stored = views.storeMention({ id: 'all-note', kind: 'note', label: 'All notes', meta: '' })
  assert.equal(stored.id, 'all')
  assert.equal(views.showMention(stored).id, 'all-note')
})
