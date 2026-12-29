import type { FolderNode, NoteDocument } from '../design/types'

export interface TreeItem {
  kind: 'note' | 'folder' | 'space'
  id: string
}
export interface TreePlace {
  spaceId: string
  folderId: string | null
}
export type Sibling = { kind: 'folder'; id: string; position: number; folder: FolderNode } | { kind: 'note'; id: string; position: number | null; note: NoteDocument }

const NO_PLACE = Number.POSITIVE_INFINITY

/** Folders and notes that lie side by side, in the order of the list. Notes nobody placed come last, by title. */
export function siblingsIn(folders: FolderNode[], notes: NoteDocument[], { spaceId, folderId }: TreePlace): Sibling[] {
  const inSpace = folders.filter((f) => f.spaceId === spaceId)
  const known = new Set(inSpace.map((f) => f.id))
  // What points at a folder that is gone lies at the top
  const home = (id: string | null) => (id && known.has(id) ? id : null)
  const found: Sibling[] = [
    ...inSpace.filter((f) => home(f.parentId) === folderId).map((folder): Sibling => ({ kind: 'folder', id: folder.id, position: folder.order, folder })),
    ...notes
      .filter((n) => n.spaceId === spaceId && !n.trashed && home(n.folderId) === folderId)
      .sort((a, b) => a.title.localeCompare(b.title, 'tr', { numeric: true }))
      .map((note): Sibling => ({ kind: 'note', id: note.id, position: note.position ?? null, note })),
  ]
  return found.sort((a, b) => {
    const [x, y] = [a.position ?? NO_PLACE, b.position ?? NO_PLACE]
    return x === y ? 0 : x - y
  })
}

/**
 * The order after `items` moved next to `anchor`. Notes behind the last placed one are left out,
 * so they stay sorted by title.
 */
export function placeBeside(siblings: Sibling[], items: TreeItem[], anchor: TreeItem, side: 'before' | 'after'): TreeItem[] {
  const rest = siblings.filter((s) => !items.some((item) => item.id === s.id))
  const at = rest.findIndex((s) => s.id === anchor.id) + (side === 'after' ? 1 : 0)
  const last = rest.findLastIndex((s) => s.position !== null)
  const order: TreeItem[] = rest.slice(0, Math.max(at, last + 1)).map(({ kind, id }) => ({ kind, id }))
  order.splice(at, 0, ...items)
  return order
}

export const keyOf = (item: TreeItem) => `${item.kind}:${item.id}`

/** The picked items from top to bottom. What lies in a picked folder goes along with it and is left out. */
export function pickedItems(spaceIds: string[], folders: FolderNode[], notes: NoteDocument[], picked: ReadonlySet<string>): TreeItem[] {
  const found: TreeItem[] = []
  const walk = (place: TreePlace) => {
    for (const { kind, id } of siblingsIn(folders, notes, place)) {
      if (picked.has(keyOf({ kind, id }))) found.push({ kind, id })
      else if (kind === 'folder') walk({ ...place, folderId: id })
    }
  }
  for (const spaceId of spaceIds) walk({ spaceId, folderId: null })
  return found
}
