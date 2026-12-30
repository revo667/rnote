import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { MarkdownBlocks } from '../editor/MarkdownBlocks'
import type {
  AgentProposedChange,
  ContextMention,
  ThinkingLevel,
  ViewState,
} from '../../design/types'
import { useVisuals } from '../../components/layout/AppShell'
import { findMentions, type AssistantPanelProps } from '../../components/panels/AssistantPanel'
import { Button } from '../../components/primitives/Button'
import { EmptyState } from '../../components/primitives/EmptyState'
import { Menu, MenuItem, MenuLabel } from '../../components/primitives/Menu'

const THINKING_STEPS: { id: ThinkingLevel; label: string; bars: number }[] = [
  { id: 'low', label: 'Low', bars: 1 },
  { id: 'medium', label: 'Medium', bars: 2 },
  { id: 'high', label: 'High', bars: 3 },
]

export interface AIWorkspaceProps
  extends Omit<Partial<AssistantPanelProps>, 'onClosePanel'> {
  state?: ViewState
  onClosePanel?: () => void
  onTogglePinThread?: (threadId: string) => void
  onDeleteThread?: (threadId: string) => void
  onRetry?: () => void
}

export function AIWorkspace({
  state = 'ready',
  agents = [],
  threads = [],
  activeThreadId = '',
  onSelectThread,
  onNewThread,
  selectedAgentId = 'claude',
  onSelectAgent,
  selectedModelId = '',
  onSelectModel,
  thinkingLevel = 'high',
  onSelectThinking,
  availableMentions = [],
  isStreaming = false,
  onSendPrompt,
  onStopStreaming,
  onResolveProposal,
  onApproveAllProposals,
  onOpenMentionTarget,
  artwork,
  prefill,
  onOpenWikiLink,
  onOpenUrl,
  onTogglePinThread,
  onDeleteThread,
  onRetry,
}: AIWorkspaceProps) {
  const { AgentIndicator, Artwork, Icon } = useVisuals()
  const [draft, setDraft] = useState('')
  const [attachedMentions, setAttachedMentions] = useState<ContextMention[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)

  useEffect(() => {
    if (!prefill) return
    setDraft(prefill.text)
    setAttachedMentions(prefill.mentions)
  }, [prefill])

  const activeAgent =
    agents.find((a) => a.id === selectedAgentId) ?? agents[0]
  const activeThread =
    threads.find((t) => t.id === activeThreadId) ?? threads[0]
  const activeModel =
    activeAgent?.models.find((m) => m.id === selectedModelId) ??
    activeAgent?.models[0]

  const allProposals = useMemo(() => {
    if (!activeThread) return []
    const items: Array<{ messageId: string; proposal: AgentProposedChange }> = []
    for (const msg of activeThread.messages) {
      for (const prop of msg.proposals ?? []) {
        items.push({ messageId: msg.id, proposal: prop })
      }
    }
    return items
  }, [activeThread])

  const pendingProposals = useMemo(
    () => allProposals.filter((p) => p.proposal.status === 'pending'),
    [allProposals],
  )

  if (state !== 'ready') {
    return (
      <div className="rn-page">
        <EmptyState
          mode={state}
          indexTag={
            state === 'error'
              ? '// CLI DRIVER DISCOVERY FAULT'
              : state === 'loading'
                ? '// PROBING LOCAL CLI AGENTS'
                : '// NO CLI AGENTS DETECTED'
          }
          title={
            state === 'error'
              ? 'Could not probe local CLI agent binaries'
              : 'No AI CLI binaries detected in PATH'
          }
          description={
            state === 'error'
              ? 'Checking PATH for claude, codex, agy, and copilot timed out. Your local vault remains fully operational.'
              : 'Install Claude Code (claude), Codex (codex), Antigravity (agy), or GitHub Copilot (copilot) locally. rnote works 100% offline without AI.'
          }
          artwork={artwork ?? <Artwork variant="assistant" />}
          primaryAction={
            state === 'error' ? (
              <Button variant="primary" onClick={onRetry}>
                Re-scan PATH
              </Button>
            ) : undefined
          }
        />
      </div>
    )
  }

  const toggleMention = (mention: ContextMention) => {
    // What was typed after @ was only there to find it
    setDraft((text) => text.replace(/@[^\n@]*$/, ''))
    setAttachedMentions((prev) =>
      prev.some((m) => m.id === mention.id)
        ? prev.filter((m) => m.id !== mention.id)
        : [...prev, mention],
    )
  }

  const submitPrompt = () => {
    const clean = draft.trim()
    if (!clean || !activeAgent?.installed || isStreaming) return
    onSendPrompt?.(clean, attachedMentions)
    setDraft('')
    setAttachedMentions([])
    setPickerOpen(false)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      submitPrompt()
    } else if (event.key === '@') {
      setPickerOpen(true)
    } else if (event.key === 'Escape' && pickerOpen) {
      setPickerOpen(false)
    }
  }

  return (
    <div className="rn-page rn-ai-workspace">
      <header className="rn-view-header">
        <div>
          <span className="rn-eyebrow">
            // LOCAL CLI AGENTS · YOUR OWN ACCOUNTS · ZERO CLOUD PROXY
          </span>
          <h1 className="rn-display-title">AI Workspace</h1>
        </div>

        <div className="rn-view-header__controls">
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<Icon name="plus" size={13} />}
            onClick={onNewThread}
          >
            New conversation
          </Button>
        </div>
      </header>

      <div className="rn-ai-studio">
        {/* Left Column: Discovered CLI Agents & Threads */}
        <aside className="rn-ai-studio__sidebar" aria-label="Agents and conversations">
          <section className="rn-ai-block">
            <span className="rn-eyebrow">// CLI DRIVERS</span>
            <div className="rn-agent-roster" role="radiogroup" aria-label="CLI Agent">
              {agents.map((agent) => {
                const selected = agent.id === selectedAgentId
                return (
                  <button
                    key={agent.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`rn-agent-card ${selected ? 'is-selected' : ''} ${
                      !agent.installed ? 'is-missing' : ''
                    }`.trim()}
                    onClick={() => onSelectAgent?.(agent.id)}
                  >
                    <AgentIndicator
                      agent={agent.id}
                      status={
                        selected && isStreaming ? 'streaming' : agent.status
                      }
                      size={16}
                    />
                    <div className="rn-agent-card__body">
                      <div className="rn-agent-card__row">
                        <strong>{agent.name}</strong>
                        <code>{agent.command}</code>
                      </div>
                      <span className="rn-agent-card__meta">
                        {agent.installed
                          ? `${agent.accountLabel} · v${agent.version ?? '?'}`
                          : agent.accountLabel}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          </section>

          <section className="rn-ai-block">
            <div className="rn-ai-block__head">
              <span className="rn-eyebrow">// THREADS ({threads.length})</span>
            </div>
            <div className="rn-thread-list">
              {threads.map((thread) => {
                const isCurrent = thread.id === activeThread?.id
                return (
                  <button
                    key={thread.id}
                    type="button"
                    className={`rn-thread-item ${isCurrent ? 'is-active' : ''}`.trim()}
                    onClick={() => onSelectThread?.(thread.id)}
                  >
                    <span className="rn-thread-item__title">
                      {thread.pinned ? `◆ ${thread.title}` : thread.title}
                    </span>
                    <span className="rn-mono-note">
                      {thread.agentId} · {thread.updatedLabel}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        </aside>

        {/* Center Column: Conversation Stream & Composer */}
        <section className="rn-ai-studio__stage" aria-label="Agent conversation">
          <div className="rn-ai-stage-bar">
            <Menu
              label="Choose model"
              width={260}
              triggerClassName="rn-assistant__model-chip"
              trigger={
                <>
                  <span>{activeModel?.name ?? 'Select model'}</span>
                  <Icon name="chevron-down" size={11} />
                </>
              }
            >
              {(close) => (
                <>
                  <MenuLabel>{activeAgent?.name} Models</MenuLabel>
                  {(activeAgent?.models ?? []).map((m) => (
                    <MenuItem
                      key={m.id}
                      title={m.name}
                      description={m.summary}
                      selected={m.id === activeModel?.id}
                      onSelect={() => {
                        onSelectModel?.(m.id)
                        close()
                      }}
                    />
                  ))}
                </>
              )}
            </Menu>

            {activeModel?.supportsThinking && (
              <div className="rn-effort" role="radiogroup" aria-label="Thinking level">
                {THINKING_STEPS.map((lvl, idx) => {
                  const activeIdx = THINKING_STEPS.findIndex(
                    (x) => x.id === thinkingLevel,
                  )
                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      role="radio"
                      aria-checked={thinkingLevel === lvl.id}
                      aria-label={`Thinking ${lvl.label}`}
                      className={`rn-effort__bar ${
                        idx <= activeIdx ? 'is-filled' : ''
                      }`.trim()}
                      onClick={() => onSelectThinking?.(lvl.id)}
                    >
                      <i style={{ height: `${5 + lvl.bars * 3}px` }} />
                    </button>
                  )
                })}
                <span className="rn-effort__label">{thinkingLevel}</span>
              </div>
            )}

            <span className="rn-ai-stage-bar__spacer" />
            <span className="rn-mono-note">
              Scope: Notes and plans · Tasks and calendar with @ · Changes need approval
            </span>
            {activeThread && activeThread.messages.length > 0 && (
              <Menu
                label="Manage conversation"
                align="end"
                width={200}
                triggerClassName="rn-icon-btn rn-icon-btn--sm rn-icon-btn--ghost"
                trigger={<Icon name="more" size={14} />}
              >
                {(close) => (
                  <>
                    <MenuItem
                      title={activeThread.pinned ? 'Unpin conversation' : 'Pin conversation'}
                      onSelect={() => {
                        onTogglePinThread?.(activeThread.id)
                        close()
                      }}
                    />
                    <MenuItem
                      title="Delete conversation"
                      danger
                      disabled={isStreaming}
                      onSelect={() => {
                        close()
                        onDeleteThread?.(activeThread.id)
                      }}
                    />
                  </>
                )}
              </Menu>
            )}
          </div>

          <div className="rn-ai-studio__messages" role="log" aria-live="polite">
            {activeThread?.messages.map((msg) => (
              <article key={msg.id} className={`rn-msg rn-msg--${msg.role}`}>
                <div className="rn-msg__meta">
                  <span className="rn-msg__author">
                    {msg.role === 'user' ? 'You' : msg.author ?? activeAgent?.name ?? 'Agent'}
                  </span>
                  <span className="rn-msg__time">{msg.timestamp}</span>
                </div>

                {msg.mentions && msg.mentions.length > 0 && (
                  <div className="rn-msg__mentions">
                    {msg.mentions.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className="rn-mention-chip"
                        onClick={() => onOpenMentionTarget?.(m)}
                      >
                        <span className="rn-mention-chip__at">@</span>
                        <span>{m.label}</span>
                      </button>
                    ))}
                  </div>
                )}

                {msg.traceSteps && msg.traceSteps.length > 0 && (
                  <ul className="rn-trace__list">
                    {msg.traceSteps.map((step, i) => (
                      <li key={`${msg.id}-step-${i}`}>{step}</li>
                    ))}
                  </ul>
                )}

                <div className="rn-msg__body">
                <MarkdownBlocks
                  content={msg.content}
                  readOnly
                  onOpenWikiLink={onOpenWikiLink}
                  onOpenUrl={onOpenUrl}
                />
              </div>
              </article>
            ))}

            {isStreaming && (
              <div className="rn-assistant__streaming" role="status">
                <AgentIndicator
                  agent={activeAgent?.id ?? 'claude'}
                  status="streaming"
                  size={15}
                />
                <span>Streaming response from local `{activeAgent?.command}` process…</span>
              </div>
            )}
          </div>

          {/* Prompt Composer */}
          <div className="rn-composer rn-composer--studio">
            {attachedMentions.length > 0 && (
              <div className="rn-composer__mentions">
                {attachedMentions.map((m) => (
                  <span key={m.id} className="rn-mention-chip">
                    <span className="rn-mention-chip__at">@</span>
                    <span>{m.label}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${m.label}`}
                      onClick={() => toggleMention(m)}
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}

            {pickerOpen && (
              <div className="rn-composer__picker" onMouseDown={(e) => e.preventDefault()} role="listbox" aria-label="Attach context">
                <div className="rn-composer__picker-head">
                  <span className="rn-eyebrow">// SELECT PERMITTED CONTEXT (@)</span>
                  <button
                    type="button"
                    className="rn-link-btn"
                    onClick={() => setPickerOpen(false)}
                  >
                    Close
                  </button>
                </div>
                {findMentions(availableMentions, draft).map((m) => {
                  const selected = attachedMentions.some((x) => x.id === m.id)
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={`rn-composer__picker-item ${
                        selected ? 'is-selected' : ''
                      }`.trim()}
                      onClick={() => toggleMention(m)}
                    >
                      <span className="rn-composer__picker-kind">{m.kind}</span>
                      <span className="rn-composer__picker-label">{m.label}</span>
                      <span className="rn-composer__picker-meta">{m.meta}</span>
                    </button>
                  )
                })}
              </div>
            )}

            <textarea
              rows={3}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={!activeAgent?.installed}
              placeholder={
                activeAgent?.installed
                  ? 'Ask your local CLI agent… e.g. "Review last week’s meeting notes, find unfinished tasks, and distribute them across this week."'
                  : `Install \`${activeAgent?.command ?? 'claude'}\` in PATH to chat with this agent.`
              }
              aria-label="AI Workspace prompt"
              className="rn-composer__input"
            />

            <div className="rn-composer__foot">
              <button
                type="button"
                className={`rn-composer__ctx-btn ${pickerOpen ? 'is-active' : ''}`.trim()}
                onClick={() => setPickerOpen((v) => !v)}
              >
                <Icon name="at" size={13} />
                <span>Attach @context</span>
              </button>
              <span className="rn-composer__hint">⌘↵ Send</span>
              {isStreaming ? (
                <Button
                  size="sm"
                  variant="danger"
                  leadingIcon={<Icon name="stop" size={12} />}
                  onClick={onStopStreaming}
                >
                  Stop agent
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!draft.trim() || !activeAgent?.installed}
                  leadingIcon={<Icon name="send" size={12} />}
                  onClick={submitPrompt}
                >
                  Run prompt
                </Button>
              )}
            </div>
          </div>
        </section>

        {/* Right Column: Staged Change Preview & User Approval Ledger */}
        <aside className="rn-ai-studio__approvals" aria-label="Staged changes for approval">
          <div className="rn-proposals__head">
            <span className="rn-eyebrow">
              // STAGED DIFFS ({pendingProposals.length} PENDING)
            </span>
            {pendingProposals.length > 1 &&
              activeThread &&
              pendingProposals[0] &&
              onApproveAllProposals && (
                <button
                  type="button"
                  className="rn-link-btn"
                  onClick={() => {
                    const messages = new Set(pendingProposals.map(item => item.messageId))
                    messages.forEach(id => onApproveAllProposals(activeThread.id, id))
                  }}
                >
                  Approve all
                </button>
              )}
          </div>

          {allProposals.length === 0 ? (
            <div className="rn-ai-approvals-empty">
              {artwork ?? <Artwork variant="assistant" />}
              <p>
                No pending database mutations. When an agent suggests creating tasks,
                blocking calendar slots, or editing notes and plans, every diff appears here for
                explicit approval.
              </p>
            </div>
          ) : (
            <div className="rn-ai-approvals-list">
              {allProposals.map(({ messageId, proposal }) => (
                <div
                  key={proposal.id}
                  className={`rn-proposal rn-proposal--${proposal.status}`}
                >
                  <div className="rn-proposal__top">
                    <span className="rn-proposal__target">
                      {proposal.targetLabel}
                    </span>
                    <span className={`rn-proposal__badge is-${proposal.status}`}>
                      {proposal.status}
                    </span>
                  </div>
                  <strong className="rn-proposal__title">{proposal.title}</strong>
                  <p className="rn-proposal__summary">{proposal.summary}</p>
                  <pre className="rn-proposal__diff">
                    {proposal.diffBefore && (
                      <span className="rn-diff-del">
                        - {proposal.diffBefore}
                        {'\n'}
                      </span>
                    )}
                    <span className="rn-diff-add">{proposal.diffAfter}</span>
                  </pre>
                  {proposal.status === 'pending' && activeThread && (
                    <div className="rn-proposal__actions">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() =>
                          onResolveProposal?.(
                            activeThread.id,
                            messageId,
                            proposal.id,
                            'approved',
                          )
                        }
                      >
                        Apply change
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          onResolveProposal?.(
                            activeThread.id,
                            messageId,
                            proposal.id,
                            'dismissed',
                          )
                        }
                      >
                        Dismiss
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
