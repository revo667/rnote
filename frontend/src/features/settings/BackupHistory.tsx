import type { BackupRecord } from '../../api/contracts'
import { Button } from '../../components/primitives/Button'

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

export function BackupHistory({ backups, names, busy, onRestore }: { backups: BackupRecord[] | null; names: Map<string, string>; busy: boolean; onRestore: (backup: BackupRecord, label: string) => void }) {
  return (
    <div>
      {backups?.map((b) => {
        const date = new Date(b.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
        return (
          <div key={`${b.target}/${b.name}`} className="rn-plan-line">
            <span className="rn-plan-grow">
              {date}
              <br />
              <span className="rn-mono-note">
                {b.target ? (names.get(b.provider) ?? 'Folder') : 'Safety copy on this Mac'} · {b.device} · {size(b.size)}
              </span>
            </span>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onRestore(b, date)}>
              Restore…
            </Button>
          </div>
        )
      })}
      {backups && !backups.length && <p className="rn-empty-inline">No backups yet. They show up here after the first one is written.</p>}
      {!backups && <p className="rn-empty-inline">Looking for backups…</p>}
    </div>
  )
}
