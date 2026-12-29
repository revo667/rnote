import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FolderNode, NoteDocument } from '../design/types.ts'
import { pickedItems, placeBeside, siblingsIn } from './tree.ts'

const folder = (id: string, order: number, parentId: string | null = null) => ({ id, spaceId: 's', parentId, name: id, order }) as FolderNode
const note = (id: string, position: number | null = null, folderId: string | null = null) => ({ id, spaceId: 's', folderId, title: id, trashed: false, position }) as NoteDocument
const top = { spaceId: 's', folderId: null }
const ids = (list: { id: string }[]) => list.map((x) => x.id).join(' ')

test('placed items come first, other notes follow by title', () => {
  const folders = [folder('F2', 5), folder('F1', 2), folder('in', 1, 'F1'), folder('lost', 9, 'gone')]
  assert.equal(ids(siblingsIn(folders, [note('ç'), note('c'), note('x', 3), note('deep', null, 'F1')], top)), 'F1 x F2 lost c ç')
  assert.equal(ids(siblingsIn(folders, [note('deep', null, 'F1')], { spaceId: 's', folderId: 'F1' })), 'in deep')
})

test('an item goes exactly between two others', () => {
  const list = siblingsIn([folder('F1', 1), folder('F2', 2)], [note('a'), note('b'), note('c')], top)
  const n = (id: string) => ({ kind: 'note' as const, id })
  const f = (id: string) => ({ kind: 'folder' as const, id })
  assert.equal(ids(placeBeside(list, [n('c')], f('F2'), 'before')), 'F1 c F2')
  assert.equal(ids(placeBeside(list, [n('c')], n('a'), 'after')), 'F1 F2 a c')
  assert.equal(ids(placeBeside(list, [f('F1')], n('b'), 'after')), 'F2 a b F1')
  assert.equal(ids(placeBeside(list, [n('new')], f('F1'), 'before')), 'new F1 F2')
  assert.equal(ids(placeBeside(list, [f('F1'), n('c')], n('a'), 'after')), 'F2 a F1 c')
})

test('picked items keep their order and take what is in them along', () => {
  const folders = [folder('F1', 1), folder('F2', 2), folder('in', 1, 'F1')]
  const notes = [note('a'), note('deep', null, 'in'), note('b', null, 'F2')]
  const picked = (...keys: string[]) => ids(pickedItems(['s'], folders, notes, new Set(keys)))
  assert.equal(picked('note:a', 'note:b', 'folder:F1', 'note:deep'), 'F1 b a')
  assert.equal(picked('note:deep', 'folder:gone'), 'deep')
})
