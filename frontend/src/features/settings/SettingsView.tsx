import { useMemo, useState } from 'react'
import { timezoneOptions } from '../../domain/dates'
import { matchesQuery } from '../../domain/text'
import type {
  AgentId,
  AgentRuntimeInfo,
  ShortcutBinding,
  UserPreferences,
  ViewState,
} from '../../design/types'
import { useVisuals } from '../../components/layout/AppShell'
import { Button } from '../../components/primitives/Button'
import { ImportSection, type ImportSectionProps } from './ImportSection'
import { SyncSection, type SyncSectionProps } from './SyncSection'
import { EmptyState } from '../../components/primitives/EmptyState'

export type SettingsSectionId =
  | 'appearance'
  | 'agents'
  | 'notifications'
  | 'data'
  | 'shortcuts'
  | 'import'
  | 'sync'

const SECTIONS: { id: SettingsSectionId; label: string; index: string }[] = [
  { id: 'appearance', label: 'Appearance & Editor', index: '01' },
  { id: 'agents', label: 'Local CLI Agents', index: '02' },
  { id: 'notifications', label: 'Notifications & Time', index: '03' },
  { id: 'data', label: 'Data & Portability', index: '04' },
  { id: 'shortcuts', label: 'Keyboard Shortcuts', index: '05' },
  { id: 'import', label: 'Import Notes', index: '06' },
  { id: 'sync', label: 'Sync & Backup', index: '07' },
]

export interface SettingsViewProps {
  state?: ViewState
  initialSection?: SettingsSectionId
  imports: ImportSectionProps
  sync: SyncSectionProps
  preferences: UserPreferences
  themeMode?: 'ink' | 'paper'
  agents?: AgentRuntimeInfo[]
  shortcuts?: ShortcutBinding[]
  onUpdatePreferences?: (patch: Partial<UserPreferences>) => void
  onThemeModeChange?: (mode: 'ink' | 'paper') => void
  onRescanAgents?: () => void
  onChooseAgent?: (agent: AgentId) => void
  onExportMarkdownVault?: () => void
  onImportICS?: () => void
  onExportICS?: () => void
  onRetry?: () => void
}

export function SettingsView({
  state = 'ready',
  initialSection = 'appearance',
  imports,
  sync,
  preferences,
  themeMode = 'ink',
  agents = [],
  shortcuts = [],
  onUpdatePreferences,
  onThemeModeChange,
  onRescanAgents,
  onChooseAgent,
  onExportMarkdownVault,
  onImportICS,
  onExportICS,
  onRetry,
}: SettingsViewProps) {
  const { AgentIndicator, Artwork, Icon } = useVisuals()
  const [activeSection, setActiveSection] =
    useState<SettingsSectionId>(initialSection)
  const [shortcutFilter, setShortcutFilter] = useState('')

  const filteredShortcuts = useMemo(
    () =>
      shortcuts.filter((s) =>
        matchesQuery(`${s.category} ${s.label} ${s.keys.join(' ')}`, shortcutFilter),
      ),
    [shortcutFilter, shortcuts],
  )

  if (state !== 'ready') {
    return (
      <div className="rn-page">
        <EmptyState
          mode={state}
          indexTag={
            state === 'error'
              ? '// PREFERENCES READ ERROR'
              : state === 'loading'
                ? '// LOADING LOCAL CONFIG'
                : '// DEFAULT PREFERENCES'
          }
          title={
            state === 'error'
              ? 'Could not load local application settings'
              : 'No custom preferences saved yet'
          }
          description="Settings are persisted locally on your Mac alongside your SQLite vault."
          artwork={<Artwork variant="empty" />}
          primaryAction={
            state === 'error' ? (
              <Button variant="primary" onClick={onRetry}>
                Retry
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  return (
    <div className="rn-page rn-settings-view">
      <header className="rn-view-header">
        <div>
          <span className="rn-eyebrow">
            // SYSTEM PREFERENCES · LOCAL-FIRST CONFIGURATION
          </span>
          <h1 className="rn-display-title">Settings</h1>
        </div>
      </header>

      <div className="rn-settings-layout">
        <nav className="rn-settings-nav" aria-label="Settings categories">
          {SECTIONS.map((sec) => (
            <button
              key={sec.id}
              type="button"
              aria-current={activeSection === sec.id ? 'true' : undefined}
              className={`rn-settings-nav__btn ${
                activeSection === sec.id ? 'is-active' : ''
              }`.trim()}
              onClick={() => setActiveSection(sec.id)}
            >
              <span className="rn-settings-nav__index">{sec.index}</span>
              <span>{sec.label}</span>
            </button>
          ))}
        </nav>

        <div className="rn-settings-panel">
          {activeSection === 'appearance' && (
            <section className="rn-settings-group" aria-label="Appearance and editor">
              <span className="rn-eyebrow">// 01 APPEARANCE & WRITING SURFACE</span>
              <h2 className="rn-section__title">Surface, typography, and motion</h2>

              <div className="rn-setting-row">
                <div className="rn-setting-row__info">
                  <strong>Surface theme</strong>
                  <span>
                    Cobalt ink dark palette or high-contrast archival paper theme.
                  </span>
                </div>
                <div className="rn-segmented" role="radiogroup" aria-label="Surface theme">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={themeMode === 'ink'}
                    className={`rn-segmented__btn ${themeMode === 'ink' ? 'is-active' : ''}`.trim()}
                    onClick={() => onThemeModeChange?.('ink')}
                  >
                    Midnight Ink
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={themeMode === 'paper'}
                    className={`rn-segmented__btn ${themeMode === 'paper' ? 'is-active' : ''}`.trim()}
                    onClick={() => onThemeModeChange?.('paper')}
                  >
                    Archival Paper
                  </button>
                </div>
              </div>

              <div className="rn-setting-row">
                <div className="rn-setting-row__info">
                  <strong>Editor line measure</strong>
                  <span>
                    Balanced reading column width (720 px default, max 780 px).
                  </span>
                </div>
                <div className="rn-segmented" role="radiogroup" aria-label="Editor width">
                  {([680, 720, 780] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      role="radio"
                      aria-checked={preferences.editorMaxWidth === w}
                      className={`rn-segmented__btn ${
                        preferences.editorMaxWidth === w ? 'is-active' : ''
                      }`.trim()}
                      onClick={() =>
                        onUpdatePreferences?.({ editorMaxWidth: w })
                      }
                    >
                      {w} px
                    </button>
                  ))}
                </div>
              </div>

              <div className="rn-setting-row">
                <div className="rn-setting-row__info">
                  <strong>Editor font size</strong>
                  <span>Archivo body scale on the texture-free writing canvas.</span>
                </div>
                <div className="rn-segmented" role="radiogroup" aria-label="Editor font size">
                  {([15, 16, 17, 18] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      role="radio"
                      aria-checked={preferences.editorFontSize === sz}
                      className={`rn-segmented__btn ${
                        preferences.editorFontSize === sz ? 'is-active' : ''
                      }`.trim()}
                      onClick={() =>
                        onUpdatePreferences?.({ editorFontSize: sz })
                      }
                    >
                      {sz} px
                    </button>
                  ))}
                </div>
              </div>

              <div className="rn-setting-row">
                <div className="rn-setting-row__info">
                  <strong>Navigation density</strong>
                  <span>34 px compact desktop rhythm or slightly looser spacing.</span>
                </div>
                <div className="rn-segmented">
                  {(['compact', 'comfortable'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={`rn-segmented__btn ${
                        preferences.density === d ? 'is-active' : ''
                      }`.trim()}
                      onClick={() => onUpdatePreferences?.({ density: d })}
                    >
                      {d === 'compact' ? 'Compact (34px)' : 'Comfortable (38px)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rn-setting-row">
                <div className="rn-setting-row__info">
                  <strong>Reduced motion</strong>
                  <span>Minimize panel transitions and agent indicator animation.</span>
                </div>
                <Button
                  size="sm"
                  variant={preferences.reducedMotion ? 'primary' : 'outline'}
                  onClick={() =>
                    onUpdatePreferences?.({
                      reducedMotion: !preferences.reducedMotion,
                    })
                  }
                >
                  {preferences.reducedMotion ? 'Reduced motion ON' : 'Standard motion'}
                </Button>
              </div>
            </section>
          )}

          {activeSection === 'agents' && (
            <section className="rn-settings-group" aria-label="Local CLI Agents">
              <div className="rn-section__head">
                <div>
                  <span className="rn-eyebrow">// 02 CLI AGENT DISCOVERY</span>
                  <h2 className="rn-section__title">
                    Local CLI binaries & context boundaries
                  </h2>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  leadingIcon={<Icon name="refresh" size={13} />}
                  onClick={onRescanAgents}
                >
                  Re-scan PATH
                </Button>
              </div>

              <div className="rn-setting-row">
                <div className="rn-setting-row__info">
                  <strong>Mutation permission policy</strong>
                  <span>
                    Control whether CLI agents can propose database changes for user
                    approval.
                  </span>
                </div>
                <div className="rn-segmented">
                  <button
                    type="button"
                    className={`rn-segmented__btn ${
                      preferences.agentWriteApproval === 'always_ask'
                        ? 'is-active'
                        : ''
                    }`.trim()}
                    onClick={() =>
                      onUpdatePreferences?.({ agentWriteApproval: 'always_ask' })
                    }
                  >
                    Preview & ask approval
                  </button>
                  <button
                    type="button"
                    className={`rn-segmented__btn ${
                      preferences.agentWriteApproval === 'read_only'
                        ? 'is-active'
                        : ''
                    }`.trim()}
                    onClick={() =>
                      onUpdatePreferences?.({ agentWriteApproval: 'read_only' })
                    }
                  >
                    Strict read-only
                  </button>
                </div>
              </div>

              <div className="rn-ledger">
                {agents.map((agent) => (
                  <div key={agent.id} className="rn-agent-setting-row">
                    <AgentIndicator
                      agent={agent.id}
                      status={agent.status}
                      size={18}
                    />
                    <div className="rn-agent-setting-row__body">
                      <div className="rn-agent-setting-row__title">
                        <strong>{agent.name}</strong>
                        <code>{agent.command}</code>
                      </div>
                      <span className="rn-mono-note">
                        {agent.installed
                          ? `${agent.binaryPath} · v${agent.version ?? '?'} · ${agent.accountLabel}`
                          : 'Binary not found in PATH — rnote remains fully functional without it'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="rn-link-btn"
                      title="Pick the program yourself. Cancel to look in PATH again."
                      onClick={() => onChooseAgent?.(agent.id)}
                    >
                      Choose…
                    </button>
                    <span
                      className={`rn-badge ${
                        agent.installed ? 'rn-badge--ok' : ''
                      }`.trim()}
                    >
                      {agent.installed ? 'Detected' : 'Missing'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeSection === 'notifications' && (
            <section className="rn-settings-group" aria-label="Notifications and timezone">
              <span className="rn-eyebrow">// 03 NOTIFICATIONS & SCHEDULE</span>
              <h2 className="rn-section__title">macOS alerts & timezone</h2>

              <div className="rn-setting-row">
                <div className="rn-setting-row__info">
                  <strong>macOS system notifications</strong>
                  <span>Deliver native desktop banners for reminders and schedule blocks.</span>
                </div>
                <Button
                  size="sm"
                  variant={preferences.macosNotifications ? 'primary' : 'outline'}
                  onClick={() =>
                    onUpdatePreferences?.({
                      macosNotifications: !preferences.macosNotifications,
                    })
                  }
                >
                  {preferences.macosNotifications ? 'Enabled' : 'Disabled'}
                </Button>
              </div>

              <div className="rn-setting-row">
                <div className="rn-setting-row__info">
                  <strong>Reminder lead time</strong>
                  <span>Default alert offset before scheduled calendar events.</span>
                </div>
                <div className="rn-segmented">
                  {([5, 15, 30] as const).map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      className={`rn-segmented__btn ${
                        preferences.reminderLeadMinutes === mins ? 'is-active' : ''
                      }`.trim()}
                      onClick={() =>
                        onUpdatePreferences?.({ reminderLeadMinutes: mins })
                      }
                    >
                      {mins} min
                    </button>
                  ))}
                </div>
              </div>

              <div className="rn-setting-row">
                <div className="rn-setting-row__info">
                  <strong>Primary timezone</strong>
                  <span>Used for daily note rollover and .ics TZID exports.</span>
                </div>
                <select
                  value={preferences.timezone}
                  onChange={(e) =>
                    onUpdatePreferences?.({ timezone: e.target.value })
                  }
                  aria-label="Primary timezone"
                  className="rn-select"
                >
                  {timezoneOptions(preferences.timezone).map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
            </section>
          )}

          {activeSection === 'data' && (
            <section className="rn-settings-group" aria-label="Data and portability">
              <span className="rn-eyebrow">// 04 LOCAL SQLITE & OPEN FORMATS</span>
              <h2 className="rn-section__title">Vault storage & open import/export</h2>

              <div className="rn-setting-row">
                <div className="rn-setting-row__info">
                  <strong>SQLite vault location</strong>
                  <code>{preferences.vaultPath}</code>
                </div>
                <span className="rn-badge rn-badge--ok">Offline-first</span>
              </div>

              <div className="rn-setting-row">
                <div className="rn-setting-row__info">
                  <strong>Markdown (.md) portability</strong>
                  <span>
                    Export your entire vault with intact{' '}
                    <code>[[wiki links]]</code>.{' '}
                    <button
                      type="button"
                      className="rn-link-btn"
                      onClick={() => setActiveSection('import')}
                    >
                      Import notes
                    </button>{' '}
                    has its own page.
                  </span>
                </div>
                <div className="rn-setting-row__btns">
                  <Button
                    size="sm"
                    variant="secondary"
                    leadingIcon={<Icon name="download" size={13} />}
                    onClick={onExportMarkdownVault}
                  >
                    Export .md vault
                  </Button>
                </div>
              </div>

              <div className="rn-setting-row">
                <div className="rn-setting-row__info">
                  <strong>Calendar (.ics) portability</strong>
                  <span>
                    Import or export standard iCalendar schedules with timezone
                    preservation.
                  </span>
                </div>
                <div className="rn-setting-row__btns">
                  <Button
                    size="sm"
                    variant="outline"
                    leadingIcon={<Icon name="upload" size={13} />}
                    onClick={onImportICS}
                  >
                    Import .ics
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    leadingIcon={<Icon name="download" size={13} />}
                    onClick={onExportICS}
                  >
                    Export .ics
                  </Button>
                </div>
              </div>
            </section>
          )}

          {activeSection === 'import' && <ImportSection {...imports} />}

          {activeSection === 'sync' && <SyncSection {...sync} />}

          {activeSection === 'shortcuts' && (
            <section className="rn-settings-group" aria-label="Keyboard shortcuts">
              <div className="rn-section__head">
                <div>
                  <span className="rn-eyebrow">// 05 KEYBOARD-FIRST ERGONOMICS</span>
                  <h2 className="rn-section__title">Keyboard shortcuts</h2>
                </div>
                <input
                  type="search"
                  value={shortcutFilter}
                  onChange={(e) => setShortcutFilter(e.target.value)}
                  placeholder="Filter shortcuts…"
                  aria-label="Filter keyboard shortcuts"
                  className="rn-input rn-input--sm"
                />
              </div>

              <div className="rn-ledger">
                {filteredShortcuts.map((sc) => (
                  <div key={sc.id} className="rn-shortcut-row">
                    <div className="rn-shortcut-row__left">
                      <span className="rn-mono-note">{sc.category}</span>
                      <strong>{sc.label}</strong>
                    </div>
                    <span className="rn-kbd-group">
                      {sc.keys.map((k, idx) => (
                        <kbd key={`${sc.id}-${idx}`} className="rn-kbd">
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
