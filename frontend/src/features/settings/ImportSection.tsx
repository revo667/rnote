import { useState } from 'react'
import type { ImportSource } from '../../api/contracts'
import type { ImportResult } from '../../stores/vault'
import type { Space } from '../../design/types'
import { Button } from '../../components/primitives/Button'

interface App {
  name: string
  hint: string
  actions: { source: ImportSource; label: string }[]
}

const APPS: App[] = [
  {
    name: 'Obsidian',
    hint: 'Choose your vault folder. Folders, [[links]], tags and attachments come along.',
    actions: [{ source: 'obsidian', label: 'Choose vault…' }],
  },
  {
    name: 'Apple Notes',
    hint: 'macOS asks for permission once. Locked notes stay out, and checklists arrive as plain lists.',
    actions: [{ source: 'appleNotes', label: 'Import' }],
  },
  {
    name: 'Notion',
    hint: 'In Notion: Settings → Export all workspace content → Markdown & CSV. Then choose the .zip.',
    actions: [{ source: 'notion', label: 'Choose .zip…' }],
  },
  {
    name: 'Evernote',
    hint: 'In Evernote, export each notebook as .enex. You can choose several at once.',
    actions: [{ source: 'evernote', label: 'Choose .enex…' }],
  },
  {
    name: 'Bear',
    hint: 'In Bear: File → Backup Notes. Then choose the .bear2bk file.',
    actions: [{ source: 'bear', label: 'Choose backup…' }],
  },
  {
    name: 'Google Keep',
    hint: 'Download Keep from takeout.google.com, then choose the .zip.',
    actions: [{ source: 'keep', label: 'Choose .zip…' }],
  },
  {
    name: 'Markdown, text and HTML',
    hint: 'Single files, or a whole folder with its subfolders.',
    actions: [
      { source: 'files', label: 'Files…' },
      { source: 'folder', label: 'Folder…' },
    ],
  },
]

export interface ImportSectionProps {
  spaces: Space[]
  spaceId: string
  onImport: (source: ImportSource, spaceId: string) => Promise<ImportResult | null>
}

export function ImportSection({ spaces, spaceId, onImport }: ImportSectionProps) {
  const [chosen, setTarget] = useState(spaceId)
  const target = spaces.some((s) => s.id === chosen) ? chosen : spaceId
  const [running, setRunning] = useState<ImportSource | null>(null)
  const [result, setResult] = useState<(ImportResult & { app: string }) | null>(null)

  const start = async (app: string, source: ImportSource) => {
    setRunning(source)
    setResult(null)
    const done = await onImport(source, target)
    setRunning(null)
    if (done) setResult({ ...done, app })
  }

  return (
    <section className="rn-settings-group rn-import" aria-label="Import notes">
      <span className="rn-eyebrow">// 06 IMPORT NOTES</span>
      <h2 className="rn-section__title">Bring your notes along</h2>

      <div className="rn-setting-row">
        <div className="rn-setting-row__info">
          <strong>Import into</strong>
          <span>Each app gets its own folder in this space. Importing again skips unchanged notes.</span>
        </div>
        <select
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          disabled={running !== null}
          aria-label="Import into space"
          className="rn-select"
        >
          {spaces.map((space) => (
            <option key={space.id} value={space.id}>
              {space.name}
            </option>
          ))}
        </select>
      </div>

      {APPS.map((app) => (
        <div key={app.name} className="rn-setting-row">
          <div className="rn-setting-row__info">
            <strong>{app.name}</strong>
            <span>{app.hint}</span>
          </div>
          <div className="rn-setting-row__btns">
            {app.actions.map(({ source, label }) => (
              <Button
                key={source}
                size="sm"
                variant="outline"
                aria-label={`${app.name}: ${label}`}
                disabled={running !== null}
                onClick={() => void start(app.name, source)}
              >
                {running === source ? 'Importing…' : label}
              </Button>
            ))}
          </div>
          {result?.app === app.name && (
            <div className={`rn-import-result ${result.failed ? 'is-failed' : ''}`.trim()} role="status">
              <span>{result.text}</span>
              {result.leftOut.length > 0 && (
                <details>
                  <summary>{result.leftOut.length} left out</summary>
                  <ul>
                    {result.leftOut.map((name, i) => (
                      <li key={i}>{name}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>
      ))}
    </section>
  )
}
