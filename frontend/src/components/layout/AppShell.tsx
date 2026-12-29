import { createContext, useContext, useMemo, type CSSProperties, type ReactNode } from 'react'
import { LAYOUT_LIMITS, type AppShellProps, type VisualComponents } from '../../design/types'
import { visuals as DEFAULT_VISUALS } from '../../design/visuals'
import { PanelDivider } from './PanelDivider'

const VisualsContext = createContext<VisualComponents>(DEFAULT_VISUALS)

export function VisualsProvider({
  visuals,
  children,
}: {
  visuals?: Partial<VisualComponents>
  children: ReactNode
}) {
  const merged = useMemo<VisualComponents>(
    () => ({
      ...DEFAULT_VISUALS,
      ...visuals,
    }),
    [visuals],
  )
  return <VisualsContext.Provider value={merged}>{children}</VisualsContext.Provider>
}

export function useVisuals(): VisualComponents {
  return useContext(VisualsContext)
}

export function AppShell({
  titleBar,
  rail,
  explorer,
  children,
  assistant,
  layout,
  onLayoutChange,
  visuals,
  commandPalette,
}: AppShellProps) {
  const showRail = !layout.focusMode
  const showExplorer = layout.explorerOpen && !layout.focusMode
  const showAssistant = layout.assistantOpen

  const shellClasses = [
    'rn-shell',
    showRail ? 'has-rail' : 'is-focus-mode',
    showExplorer ? 'has-explorer' : '',
    showAssistant ? 'has-assistant' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <VisualsProvider visuals={visuals}>
      <div
        className={shellClasses}
        data-view={layout.view}
        style={
          {
            '--explorer-width': `${layout.explorerWidth}px`,
            '--assistant-width': `${layout.assistantWidth}px`,
          } as CSSProperties
        }
      >
        <a href="#rn-main-workspace" className="rn-skip-link">
          Skip to workspace
        </a>

        <header className="rn-shell__titlebar">{titleBar}</header>

        <div className="rn-shell__body">
          {showRail && (
            <nav className="rn-shell__rail" aria-label="Primary sections">
              {rail}
            </nav>
          )}

          {showExplorer && (
            <>
              <aside className="rn-shell__explorer" aria-label="Workspace explorer">
                {explorer}
              </aside>
              <PanelDivider
                label="Resize explorer panel"
                side="left"
                value={layout.explorerWidth}
                min={LAYOUT_LIMITS.explorerMin}
                max={LAYOUT_LIMITS.explorerMax}
                defaultValue={LAYOUT_LIMITS.explorerDefault}
                onChange={(explorerWidth) => onLayoutChange({ explorerWidth })}
              />
            </>
          )}

          <main
            id="rn-main-workspace"
            className="rn-shell__workspace"
            tabIndex={-1}
          >
            {children}
          </main>

          {showAssistant && (
            <>
              <div
                className="rn-shell__assistant-backdrop"
                aria-hidden="true"
                onClick={() => onLayoutChange({ assistantOpen: false })}
              />
              <PanelDivider
                label="Resize AI assistant panel"
                side="right"
                value={layout.assistantWidth}
                min={LAYOUT_LIMITS.assistantMin}
                max={LAYOUT_LIMITS.assistantMax}
                defaultValue={LAYOUT_LIMITS.assistantDefault}
                onChange={(assistantWidth) => onLayoutChange({ assistantWidth })}
              />
              <aside className="rn-shell__assistant" aria-label="AI Assistant">
                {assistant}
              </aside>
            </>
          )}
        </div>

        {commandPalette}
      </div>
    </VisualsProvider>
  )
}
