import { useCallback, useEffect, useState } from 'react'
import { client } from '../../api/client'
import type { BackupRecord, SyncConfig, SyncContents, SyncState, SyncWrites } from '../../api/contracts'
import { Button } from '../../components/primitives/Button'
import type { Space } from '../../design/types'
import * as vault from '../../stores/vault'
import { BackupHistory } from './BackupHistory'
import { AddProvider, SyncProvider } from './SyncProvider'
import '../planning/plans.css'

const CONTENTS: Record<keyof SyncContents, string> = {
  notes: 'Notes & folders',
  tasks: 'Tasks',
  calendar: 'Calendar',
  planning: 'Planning, with roadmaps',
  attachments: 'Attachments',
  preferences: 'Appearance & preferences',
  ai: 'AI conversations',
}

/** What people call the rows of these tables. Others are named after their table. */
const KINDS: Record<string, string> = {
  mind_cards: 'Card',
  mind_edges: 'Line between cards',
  sport_daily: 'Sport day',
  exercise_sets: 'Exercise set',
  course_topics: 'Course topic',
  course_schedule: 'Lesson',
  study_sessions: 'Study session',
  habit_entries: 'Habit entry',
  goal_milestones: 'Milestone',
  reading_entries: 'Reading entry',
  book_quotes: 'Quote',
}
const kindOf = (table: string) => KINDS[table] ?? table.replace(/ies$/, 'y').replace(/s$/, '').replaceAll('_', ' ')

export interface SyncSectionProps {
  spaces: Space[]
  onConfirm: (request: { title: string; detail: string; action: string; onConfirm: () => void }) => void
}

export function SyncSection({ spaces, onConfirm }: SyncSectionProps) {
  const [state, setState] = useState<SyncState | null>(null)
  const [backups, setBackups] = useState<BackupRecord[] | null>(null)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  /** The id of the folder at work, or what else runs */
  const [busy, setBusy] = useState('')
  const [device, setDevice] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setState(await client.syncState())
      setBackups(await client.backups())
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])
  useEffect(() => {
    if (!client.desktop) return
    void refresh()
    const stop = client.subscribe((event) => event.type === 'sync' && void refresh())
    // Changes made while this is open are counted too
    const poll = setInterval(() => document.visibilityState === 'visible' && void client.syncState().then(setState, () => {}), 5000)
    return () => {
      stop()
      clearInterval(poll)
    }
  }, [refresh])

  /** Runs one thing at a time and shows the state after it, also after a failure */
  const run = async (name: string, job: () => Promise<unknown>) => {
    setBusy(name)
    setError('')
    let failed = ''
    try {
      await job()
    } catch (e) {
      failed = e instanceof Error ? e.message : String(e)
    }
    await refresh()
    if (failed) setError(failed)
    setBusy('')
    return !failed
  }
  const change = <M extends keyof SyncWrites>(method: M, params: SyncWrites[M], name: string = method) => run(name, async () => setState(await client.changeSync(method, params)))

  const head = (
    <>
      <span className="rn-eyebrow">// 07 SYNC & BACKUP</span>
      <h2 className="rn-section__title">Copies in a folder you own</h2>
    </>
  )
  if (!client.desktop || !state) {
    return (
      <section className="rn-settings-group" aria-label="Sync and backup">
        {head}
        {error ? <p className="rn-sync-error">{error}</p> : <p className="rn-empty-inline">{client.desktop ? 'Reading the sync state…' : 'Sync and backup work in the desktop app. This preview keeps nothing.'}</p>}
      </section>
    )
  }

  const { config, targets, conflicts, providers } = state
  const names = new Map<string, string>(providers.map((p) => [p.id, p.name]))
  const configure = (fields: Partial<SyncConfig>) => void change('setSync', { ...config, ...fields })
  const included = (id: string) => !config.spaces || config.spaces.includes(id)
  const twoWay = targets.find((t) => t.mode === 'sync')

  return (
    <section className="rn-settings-group" aria-label="Sync and backup">
      {head}
      <p className="rn-mono-note">
        Your vault stays on this Mac. rnote writes copies to a folder, and the app of iCloud Drive, Google Drive or Proton Drive uploads that folder on its own. “Written” here means written to the folder: rnote cannot see whether the upload has finished.
      </p>
      {error && (
        <p className="rn-sync-error" role="alert">
          {error}
        </p>
      )}

      {conflicts.length > 0 && (
        <div>
          <h3 className="rn-section__title">Changed on two devices</h3>
          {conflicts.map((c) => (
            <div key={c.id} className="rn-sync-target">
              <strong>
                {c.title || 'Untitled'} <span className="rn-badge">{kindOf(c.kind)}</span>
              </strong>
              <div className="rn-sync-versions">
                <div>
                  <span className="rn-mono-note">On this Mac</span>
                  <pre>{c.mine ?? 'Deleted here'}</pre>
                </div>
                <div>
                  <span className="rn-mono-note">From {c.device}</span>
                  <pre>{c.theirs ?? 'Deleted there'}</pre>
                </div>
              </div>
              <div className="rn-plan-bar">
                {(['mine', 'theirs', 'both'] as const).map(
                  (choice) =>
                    (choice !== 'both' || c.canKeepBoth) && (
                      <Button key={choice} size="sm" variant="outline" disabled={!!busy} onClick={() => void run(c.id, () => vault.runSync('resolveConflict', { id: c.id, choice }))}>
                        {choice === 'mine' ? 'Keep this Mac’s' : choice === 'theirs' ? `Keep ${c.device}’s` : 'Keep both'}
                      </Button>
                    ),
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="rn-setting-row">
        <div className="rn-setting-row__info">
          <strong>Automatic backup</strong>
          <span>{targets.length ? 'Runs while rnote is open. What was missed is made up for.' : 'Add a folder below to begin. Nothing leaves this Mac before that.'}</span>
        </div>
        <Button size="sm" variant={config.auto && targets.length ? 'primary' : 'outline'} aria-pressed={config.auto} disabled={!targets.length || !!busy} onClick={() => configure({ auto: !config.auto })}>
          {config.auto && targets.length ? 'On' : 'Off'}
        </Button>
      </div>

      <div>
        {targets.map((t) => (
          <SyncProvider
            key={t.id}
            target={t}
            name={names.get(t.provider) ?? 'Folder'}
            busy={busy === t.id}
            twoWayTaken={!!twoWay && twoWay.id !== t.id}
            onSchedule={({ mode, frequency }) => void change('setTarget', { id: t.id, schedule: { mode, frequency } })}
            onRun={() => void run(t.id, () => vault.runSync('syncNow', { id: t.id }))}
            onUnlock={(password) => void change('unlockTarget', { id: t.id, password }, t.id)}
            onRemove={() =>
              onConfirm({
                title: 'Stop using this folder?',
                detail: `rnote no longer writes to ${t.path}. The backups in it stay.`,
                action: 'Stop using it',
                onConfirm: () => void change('removeTarget', { id: t.id }),
              })
            }
          />
        ))}
        {adding ? (
          <AddProvider
            providers={providers}
            twoWayTaken={!!twoWay}
            busy={busy === 'addTarget'}
            onChooseFolder={client.chooseFolder}
            onAdd={(target) => void change('addTarget', target).then((ok) => ok && setAdding(false))}
            onCancel={() => setAdding(false)}
          />
        ) : (
          <div className="rn-sync-target">
            <div>
              <Button size="sm" variant={targets.length ? 'outline' : 'primary'} onClick={() => setAdding(true)}>
                {targets.length ? 'Add another folder' : 'Add a folder'}
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="rn-setting-row">
        <div className="rn-setting-row__info">
          <strong>What is included</strong>
          <span>API keys, sign-ins of AI tools and folder paths of this Mac are never included.</span>
          <div className="rn-sync-checks">
            {(Object.keys(CONTENTS) as (keyof SyncContents)[]).map((key) => (
              <label key={key}>
                <input type="checkbox" checked={config.contents[key]} disabled={!!busy} onChange={(e) => configure({ contents: { ...config.contents, [key]: e.target.checked } })} />
                {CONTENTS[key]}
              </label>
            ))}
          </div>
        </div>
      </div>

      <div className="rn-setting-row">
        <div className="rn-setting-row__info">
          <strong>Spaces</strong>
          <div className="rn-sync-checks">
            <label>
              <input type="checkbox" checked={!config.spaces} disabled={!!busy} onChange={(e) => configure({ spaces: e.target.checked ? null : spaces.map((s) => s.id) })} />
              All, also new ones
            </label>
            {config.spaces &&
              spaces.map((s) => (
                <label key={s.id}>
                  <input
                    type="checkbox"
                    checked={included(s.id)}
                    disabled={!!busy || (config.spaces!.length === 1 && included(s.id))}
                    onChange={(e) => configure({ spaces: e.target.checked ? [...config.spaces!, s.id] : config.spaces!.filter((id) => id !== s.id) })}
                  />
                  {s.name}
                </label>
              ))}
          </div>
        </div>
      </div>

      <div className="rn-setting-row">
        <div className="rn-setting-row__info">
          <strong>Name of this Mac</strong>
          <span>Shown next to its backups and in conflicts.</span>
        </div>
        <input
          className="rn-input rn-input--sm"
          aria-label="Name of this Mac"
          value={device ?? config.deviceName}
          onChange={(e) => setDevice(e.target.value)}
          onBlur={() => {
            if (device?.trim() && device.trim() !== config.deviceName) configure({ deviceName: device.trim() })
            setDevice(null)
          }}
        />
      </div>

      <div>
        <h3 className="rn-section__title">Backup history</h3>
        <BackupHistory
          backups={backups}
          names={names}
          busy={!!busy}
          onRestore={(b, date) =>
            onConfirm({
              title: 'Restore this backup?',
              detail: `Your vault goes back to ${date}. What the backup does not cover stays as it is. rnote first makes a safety copy of the vault as it is now, which you can restore from this list.${twoWay ? ' With two-way sync your other devices follow.' : ''}`,
              action: 'Restore',
              onConfirm: () =>
                void run('restore', async () => {
                  if (await vault.runSync('restoreBackup', { target: b.target, name: b.name })) vault.notify(`Restored the backup of ${date}`)
                }),
            })
          }
        />
      </div>
    </section>
  )
}
