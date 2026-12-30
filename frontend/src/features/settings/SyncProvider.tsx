import { useState } from 'react'
import type { NewTarget, SyncSchedule, SyncState, SyncTarget } from '../../api/contracts'
import { Button } from '../../components/primitives/Button'

const MODES = { backup: 'Backup only', sync: 'Two-way sync', manual: 'Manual' } as const
const FREQUENCIES: [number, string][] = [
  [0, 'After every change'],
  [5, 'Every 5 minutes'],
  [15, 'Every 15 minutes'],
  [60, 'Every hour'],
  [1440, 'Every day'],
  [-1, 'Only when I ask'],
]

const when = (ms: number) => (ms ? new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'Never')

/** How and when a folder is written. Only one folder can sync both ways. */
export function ScheduleFields({ value, onChange, twoWayTaken }: { value: SyncSchedule; onChange: (value: SyncSchedule) => void; twoWayTaken: boolean }) {
  return (
    <div className="rn-plan-fields">
      <label className="rn-field">
        Mode
        <select
          className="rn-select"
          value={value.mode}
          onChange={(e) => {
            const mode = e.target.value as SyncSchedule['mode']
            onChange({ mode, frequency: mode === 'manual' ? -1 : value.frequency })
          }}
        >
          {Object.entries(MODES).map(([id, name]) => (
            <option key={id} value={id} disabled={id === 'sync' && twoWayTaken && value.mode !== 'sync'}>
              {name}
              {id === 'sync' && twoWayTaken && value.mode !== 'sync' ? ' (another folder has it)' : ''}
            </option>
          ))}
        </select>
      </label>
      {value.mode !== 'manual' && (
        <label className="rn-field">
          How often
          <select className="rn-select" value={value.frequency} onChange={(e) => onChange({ ...value, frequency: Number(e.target.value) })}>
            {FREQUENCIES.map(([minutes, name]) => (
              <option key={minutes} value={minutes}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}

/** One folder that backups go to */
export function SyncProvider({
  target,
  name,
  busy,
  twoWayTaken,
  onSchedule,
  onRun,
  onUnlock,
  onRemove,
}: {
  target: SyncTarget
  name: string
  busy: boolean
  twoWayTaken: boolean
  onSchedule: (schedule: SyncSchedule) => void
  onRun: () => void
  onUnlock: (password: string) => void
  onRemove: () => void
}) {
  const [password, setPassword] = useState('')
  const running = target.running || busy
  return (
    <div className="rn-sync-target">
      <div className="rn-plan-bar">
        <strong>{name}</strong>
        <span className="rn-badge">{MODES[target.mode]}</span>
        {target.encrypted && <span className="rn-badge">Encrypted</span>}
        <div className="rn-plan-bar rn-plan-bar__end">
          <Button size="sm" variant="outline" disabled={running || target.locked} onClick={onRun}>
            {running ? 'Working…' : target.mode === 'sync' ? 'Sync now' : 'Back up now'}
          </Button>
          <button type="button" className="rn-link-btn" onClick={onRemove}>
            Remove
          </button>
        </div>
      </div>
      <code>{target.path}</code>
      <span className="rn-mono-note" role="status">
        Last written to the folder: {when(target.lastSuccess)} · {target.pending === 1 ? '1 change' : `${target.pending} changes`} waiting
        {target.unread > 0 && ` · ${target.unread} ${target.unread === 1 ? 'file' : 'files'} not delivered yet by ${name}`}
      </span>
      {target.error && (
        <span className="rn-sync-error" role="alert">
          {target.error}
        </span>
      )}
      {target.locked && (
        <form
          className="rn-plan-add"
          onSubmit={(e) => {
            e.preventDefault()
            onUnlock(password)
            setPassword('')
          }}
        >
          <input type="password" className="rn-input rn-input--sm" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password of this backup" aria-label="Password of this backup" autoComplete="off" />
          <button type="submit" className="rn-link-btn" disabled={!password || busy}>
            Unlock
          </button>
        </form>
      )}
      <ScheduleFields value={target} twoWayTaken={twoWayTaken} onChange={onSchedule} />
    </div>
  )
}

/** Where to, how often, and with which password */
export function AddProvider({
  providers,
  twoWayTaken,
  busy,
  onChooseFolder,
  onAdd,
  onCancel,
}: {
  providers: SyncState['providers']
  twoWayTaken: boolean
  busy: boolean
  onChooseFolder: (start: string | null) => Promise<string | null>
  onAdd: (target: NewTarget) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<Omit<NewTarget, 'password'>>({ provider: providers[0].id, path: providers[0].path ?? '', mode: 'backup', frequency: 0 })
  const [encrypt, setEncrypt] = useState(false)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const provider = providers.find((p) => p.id === draft.provider)!
  const problem = !draft.path ? 'Choose a folder.' : encrypt && password.length < 8 ? 'The password needs at least 8 characters.' : encrypt && password !== again ? 'The two passwords are not the same.' : null
  return (
    <form
      className="rn-sync-target"
      onSubmit={(e) => {
        e.preventDefault()
        if (!problem) onAdd({ ...draft, password: encrypt ? password : null })
      }}
    >
      <div className="rn-plan-choices" role="radiogroup" aria-label="Provider">
        {providers.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={p.id === draft.provider} className="rn-plan-choice" onClick={() => setDraft({ ...draft, provider: p.id, path: p.path ?? '' })}>
            {p.name}
            <span>{p.id === 'folder' ? 'Any folder on this Mac' : p.path ? 'Found on this Mac' : 'Its folder was not found'}</span>
          </button>
        ))}
      </div>
      <div className="rn-plan-bar">
        <code>{draft.path || (provider.id === 'folder' ? 'No folder chosen' : `Install the ${provider.name} app, or choose its folder yourself.`)}</code>
        <Button
          size="sm"
          variant="outline"
          onClick={async () => {
            const path = await onChooseFolder(draft.path || null)
            if (path) setDraft((d) => ({ ...d, path }))
          }}
        >
          Choose folder…
        </Button>
      </div>
      <ScheduleFields value={draft} twoWayTaken={twoWayTaken} onChange={(schedule) => setDraft({ ...draft, mode: schedule.mode, frequency: schedule.frequency })} />
      <div className="rn-sync-checks">
        <label>
          <input type="checkbox" checked={encrypt} onChange={(e) => setEncrypt(e.target.checked)} />
          Encrypt with a password
        </label>
      </div>
      {encrypt && (
        <>
          <div className="rn-plan-fields">
            <label className="rn-field">
              Password
              <input type="password" className="rn-input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </label>
            <label className="rn-field">
              Again
              <input type="password" className="rn-input" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
            </label>
          </div>
          <span className="rn-mono-note">Nobody can recover this password. Without it the backup cannot be read. If the folder already holds an encrypted rnote backup, type the password of that one.</span>
        </>
      )}
      <div className="rn-plan-bar">
        <Button type="submit" size="sm" variant="primary" disabled={!!problem || busy}>
          {busy ? 'Working…' : 'Turn on'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {problem && <span className="rn-mono-note">{problem}</span>}
      </div>
    </form>
  )
}
