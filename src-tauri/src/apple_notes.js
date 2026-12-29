// Runs in osascript. Prints one note as JSON on each line, `read::apple_notes` in rnote-core reads them.
function run() {
  const app = Application('Notes')
  // What macOS calls the folder of deleted notes in each language
  const deleted = new Set(['Apagadas', 'Baru Dihapus', 'Eliminadas', 'Eliminades fa poc', 'Eliminate', 'Nedavno izbrisano', 'Nedavno obrisano', 'Nedávno smazané', 'Nedávno vymazané', 'Nemrég törölt', 'Nylig slettet', 'Ostatnio usunięte', 'Recent verwijderd', 'Recently Deleted', 'Recién eliminado', 'Senast raderade', 'Slettet for nylig', 'Son Silinenler', 'Suppr. récentes', 'Terbaru Dipadam', 'Zuletzt gelöscht', 'Äskettäin poistetut', 'Đã xóa gần đây', 'Șterse recent', 'Πρόσφατες διαγραφές', 'Недавно видалені', 'Недавно удаленные', 'נמחקו לאחרונה', 'المحذوفة مؤخرًا', 'हालिया डिलीट किए गए', 'ที่ลบล่าสุด', '最近删除', '最近刪除', '最近削除した項目', '최근 삭제된 항목'])
  const seen = new Set()
  const lines = []
  const attempt = (get, otherwise) => {
    try {
      return get()
    } catch (e) {
      return otherwise
    }
  }

  function walk(folder, path) {
    const id = folder.id()
    if (seen.has(id)) return
    seen.add(id)
    const name = folder.name()
    if (path.length === 1 && deleted.has(name)) return
    const here = path.concat(name)
    for (const note of folder.notes()) {
      const noteId = attempt(() => note.id(), null)
      if (!noteId || seen.has(noteId)) continue
      seen.add(noteId)
      const locked = attempt(() => note.passwordProtected(), false)
      lines.push(
        JSON.stringify({
          id: noteId,
          name: attempt(() => note.name(), '') || 'Untitled',
          folder: here,
          created: attempt(() => note.creationDate().toISOString(), null),
          modified: attempt(() => note.modificationDate().toISOString(), null),
          body: locked ? null : attempt(() => note.body(), null),
        }),
      )
    }
    for (const inner of folder.folders()) walk(inner, here)
  }

  for (const account of app.accounts()) {
    const accountId = account.id()
    const folders = account.folders()
    // An account may list nested folders too. Those come with their parent.
    const top = folders.filter((f) => attempt(() => f.container().id(), accountId) === accountId)
    for (const folder of top.concat(folders)) walk(folder, [account.name()])
  }
  return lines.join('\n')
}
