import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { matchesQuery } from '../../domain/text'
import { MarkdownBlocks } from '../../features/editor/MarkdownBlocks'
import type {
  AgentId,
  AgentProposedChange,
  AgentRuntimeInfo,
  ChatThread,
  ContextMention,
  ThinkingLevel,
} from '../../design/types'
import { useVisuals } from '../layout/AppShell'
import { Button } from '../primitives/Button'
import { IconButton } from '../primitives/IconButton'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '../primitives/Menu'

const THINKING_LEVELS: { id: ThinkingLevel; label: string; bars: number }[] = [
  { id: 'low', label: 'Low', bars: 1 },
  { id: 'medium', label: 'Med', bars: 2 },
  { id: 'high', label: 'High', bars: 3 },
]

export interface ComposerPrefill {
  text: string
  mentions: ContextMention[]
}

/** The part of the draft after the last @, which filters the list of things to attach */
export const mentionQuery = (draft: string) => /@([^\n@]*)$/.exec(draft)?.[1] ?? ''

export function findMentions(all: ContextMention[], draft: string): ContextMention[] {
  const query = mentionQuery(draft)
  return all.filter((m) => matchesQuery(m.label, query)).slice(0, 40)
}

export interface AssistantPanelProps {
  agents: AgentRuntimeInfo[]
  threads: ChatThread[]
  activeThreadId: string
  onSelectThread: (threadId: string) => void
  onNewThread: () => void
  selectedAgentId: AgentId
  onSelectAgent: (agentId: AgentId) => void
  selectedModelId: string
  onSelectModel: (modelId: string) => void
  thinkingLevel: ThinkingLevel
  onSelectThinking: (level: ThinkingLevel) => void
  availableMentions: ContextMention[]
  isStreaming?: boolean
  /** Text to put into the composer. A new object fills it again. */
  prefill?: ComposerPrefill | null
  onOpenWikiLink?: (title: string) => void
  onOpenUrl?: (url: string) => void
  onSendPrompt: (prompt: string, mentions: ContextMention[]) => void
  onStopStreaming?: () => void
  onResolveProposal: (
    threadId: string,
    messageId: string,
    proposalId: string,
    decision: 'approved' | 'dismissed',
  ) => void
  onApproveAllProposals?: (threadId: string, messageId: string) => void
  onOpenMentionTarget?: (mention: ContextMention) => void
  onExpandWorkspace?: () => void
  onClosePanel: () => void
  artwork?: ReactNode
}

export function AssistantPanel({
  agents,
  threads,
  activeThreadId,
  onSelectThread,
  onNewThread,
  selectedAgentId,
  onSelectAgent,
  selectedModelId,
  onSelectModel,
  thinkingLevel,
  onSelectThinking,
  availableMentions,
  isStreaming = false,
  prefill,
  onOpenWikiLink,
  onOpenUrl,
  onSendPrompt,
  onStopStreaming,
  onResolveProposal,
  onApproveAllProposals,
  onOpenMentionTarget,
  onExpandWorkspace,
  onClosePanel,
  artwork,
}: AssistantPanelProps) {
  const { Icon, AgentIndicator, Artwork } = useVisuals()
  const [draft, setDraft] = useState('')
  const [attachedMentions, setAttachedMentions] = useState<ContextMention[]>([])
  const [mentionPickerOpen, setMentionPickerOpen] = useState(false)
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({})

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

  const installedCount = useMemo(
    () => agents.filter((a) => a.installed).length,
    [agents],
  )

  const submitPrompt = () => {
    const clean = draft.trim()
    if (!clean || !activeAgent?.installed || isStreaming) return
    onSendPrompt(clean, attachedMentions)
    setDraft('')
    setAttachedMentions([])
    setMentionPickerOpen(false)
  }

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      submitPrompt()
    } else if (event.key === '@') {
      setMentionPickerOpen(true)
    } else if (event.key === 'Escape' && mentionPickerOpen) {
      event.preventDefault()
      setMentionPickerOpen(false)
    }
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

  return (
    <div className="rn-assistant">
      {/* Top Header: Agent switcher + Thread controls */}
      <header className="rn-assistant__header">
        <Menu
          label="Select CLI Agent"
          width={248}
          triggerClassName="rn-assistant__agent-btn"
          trigger={
            <>
              <AgentIndicator
                agent={activeAgent?.id ?? 'claude'}
                status={isStreaming ? 'streaming' : activeAgent?.status}
                size={16}
              />
              <span className="rn-assistant__agent-name">
                {activeAgent?.name ?? 'Claude Code'}
              </span>
              <code className="rn-assistant__cli-tag">
                {activeAgent?.command ?? 'claude'}
              </code>
              <Icon name="chevron-down" size={12} />
            </>
          }
        >
          {(close) => (
            <>
              <MenuLabel>Local CLI Agents ({installedCount}/4 detected)</MenuLabel>
              {agents.map((agent) => (
                <MenuItem
                  key={agent.id}
                  icon={
                    <AgentIndicator
                      agent={agent.id}
                      status={agent.status}
                      size={14}
                    />
                  }
                  title={`${agent.name} (${agent.command})`}
                  description={
                    agent.installed
                      ? `${agent.accountLabel} · ${agent.binaryPath}`
                      : agent.accountLabel
                  }
                  selected={agent.id === selectedAgentId}
                  onSelect={() => {
                    onSelectAgent(agent.id)
                    close()
                  }}
                />
              ))}
            </>
          )}
        </Menu>

        <div className="rn-assistant__top-actions">
          <IconButton
            size="sm"
            label="New chat"
            title="New chat"
            onClick={onNewThread}
          >
            <Icon name="plus" size={14} />
          </IconButton>

          <Menu
            label="Recent conversations"
            align="end"
            width={250}
            triggerClassName="rn-icon-btn rn-icon-btn--sm rn-icon-btn--ghost"
            trigger={<Icon name="clock" size={14} />}
          >
            {(close) => (
              <>
                <MenuLabel>Recent Threads</MenuLabel>
                {threads.map((thread) => (
                  <MenuItem
                    key={thread.id}
                    title={thread.pinned ? `◆ ${thread.title}` : thread.title}
                    description={`${thread.agentId} · ${thread.updatedLabel}`}
                    selected={thread.id === activeThread?.id}
                    onSelect={() => {
                      onSelectThread(thread.id)
                      close()
                    }}
                  />
                ))}
                <MenuSeparator />
                <MenuItem
                  icon={<Icon name="plus" size={13} />}
                  title="Start fresh thread"
                  onSelect={() => {
                    onNewThread()
                    close()
                  }}
                />
              </>
            )}
          </Menu>

          {onExpandWorkspace && (
            <IconButton
              size="sm"
              label="Open full AI Workspace"
              title="Open full AI Workspace"
              onClick={onExpandWorkspace}
            >
              <Icon name="external" size={13} />
            </IconButton>
          )}

          <IconButton
            size="sm"
            label="Close AI Assistant"
            title="Close AI Assistant (⌘J)"
            onClick={onClosePanel}
          >
            <Icon name="close" size={14} />
          </IconButton>
        </div>
      </header>

      {/* Subbar: Model selector + Thinking Effort bars + Permission scope badge */}
      <div className="rn-assistant__subbar">
        <Menu
          label="Select model"
          width={236}
          triggerClassName="rn-assistant__model-chip"
          trigger={
            <>
              <span>{activeModel?.name ?? 'Model'}</span>
              <Icon name="chevron-down" size={11} />
            </>
          }
        >
          {(close) => (
            <>
              <MenuLabel>{activeAgent?.name} Models</MenuLabel>
              {(activeAgent?.models ?? []).map((model) => (
                <MenuItem
                  key={model.id}
                  title={model.name}
                  description={model.summary}
                  selected={model.id === activeModel?.id}
                  onSelect={() => {
                    onSelectModel(model.id)
                    close()
                  }}
                />
              ))}
            </>
          )}
        </Menu>

        {activeModel?.supportsThinking && (
          <div
            className="rn-effort"
            role="radiogroup"
            aria-label="Thinking level"
            title="Thinking level"
          >
            {THINKING_LEVELS.map((lvl) => {
              const activeIdx = THINKING_LEVELS.findIndex(
                (x) => x.id === thinkingLevel,
              )
              const currentIdx = THINKING_LEVELS.findIndex(
                (x) => x.id === lvl.id,
              )
              const filled = currentIdx <= activeIdx
              return (
                <button
                  key={lvl.id}
                  type="button"
                  role="radio"
                  aria-checked={thinkingLevel === lvl.id}
                  aria-label={`Thinking: ${lvl.label}`}
                  className={`rn-effort__bar ${filled ? 'is-filled' : ''}`.trim()}
                  onClick={() => onSelectThinking(lvl.id)}
                >
                  <i style={{ height: `${5 + lvl.bars * 3}px` }} />
                </button>
              )
            })}
            <span className="rn-effort__label">{thinkingLevel}</span>
          </div>
        )}

        <span className="rn-assistant__scope" title="Agent writes require explicit approval">
          Ask to write
        </span>
      </div>

      {/* Offline / Missing CLI fallback banner */}
      {activeAgent && !activeAgent.installed && (
        <div className="rn-assistant__offline-banner" role="status">
          <strong>{activeAgent.name} CLI not detected</strong>
          <p>
            Install <code>{activeAgent.command}</code> in your local PATH or switch to an
            available CLI agent. Notes, Tasks, and Calendar remain 100% usable offline.
          </p>
        </div>
      )}

      {/* Messages Feed */}
      <div className="rn-assistant__feed" role="log" aria-live="polite">
        {(!activeThread || activeThread.messages.length === 0) && (
          <div className="rn-assistant__empty">
            {artwork ?? <Artwork variant="assistant" />}
            <span className="rn-eyebrow">// BOUNDED LOCAL AGENT</span>
            <h4>Plan, synthesize, or extract tasks</h4>
            <p>
              The agent can look up your notes and plans itself. Attach tasks or the calendar
              with <code>@</code>. Every change waits for your approval.
            </p>
          </div>
        )}

        {activeThread?.messages.map((msg) => {
          const pendingProposals =
            msg.proposals?.filter((p) => p.status === 'pending') ?? []
          const traceOpen = Boolean(expandedTraces[msg.id])

          return (
            <article
              key={msg.id}
              className={`rn-msg rn-msg--${msg.role}`}
            >
              <div className="rn-msg__meta">
                <span className="rn-msg__author">
                  {msg.role === 'user' ? 'You' : msg.author ?? activeAgent?.name ?? 'Agent'}
                </span>
                <span className="rn-msg__time">{msg.timestamp}</span>
              </div>

              {msg.mentions && msg.mentions.length > 0 && (
                <div className="rn-msg__mentions">
                  {msg.mentions.map((mention) => (
                    <button
                      key={mention.id}
                      type="button"
                      className="rn-mention-chip"
                      onClick={() => onOpenMentionTarget?.(mention)}
                    >
                      <span className="rn-mention-chip__at">@</span>
                      <span>{mention.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {msg.traceSteps && msg.traceSteps.length > 0 && (
                <div className="rn-trace">
                  <button
                    type="button"
                    className="rn-trace__toggle"
                    aria-expanded={traceOpen}
                    onClick={() =>
                      setExpandedTraces((prev) => ({
                        ...prev,
                        [msg.id]: !prev[msg.id],
                      }))
                    }
                  >
                    <Icon
                      name={traceOpen ? 'chevron-down' : 'chevron-right'}
                      size={11}
                    />
                    <span>{msg.traceSteps.length} context inspection steps</span>
                  </button>
                  {traceOpen && (
                    <ul className="rn-trace__list">
                      {msg.traceSteps.map((step, idx) => (
                        <li key={`${msg.id}-trace-${idx}`}>{step}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="rn-msg__body">
                <MarkdownBlocks
                  content={msg.content}
                  readOnly
                  onOpenWikiLink={onOpenWikiLink}
                  onOpenUrl={onOpenUrl}
                />
              </div>

              {/* Change Preview & User Approval Cards */}
              {msg.proposals && msg.proposals.length > 0 && (
                <div className="rn-proposals" aria-label="Proposed workspace changes">
                  <div className="rn-proposals__head">
                    <span className="rn-eyebrow">
                      // CHANGE PREVIEW ({pendingProposals.length} PENDING)
                    </span>
                    {pendingProposals.length > 1 && onApproveAllProposals && (
                      <button
                        type="button"
                        className="rn-link-btn"
                        onClick={() =>
                          onApproveAllProposals(activeThread.id, msg.id)
                        }
                      >
                        Approve all
                      </button>
                    )}
                  </div>

                  {msg.proposals.map((proposal: AgentProposedChange) => (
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
                      <strong className="rn-proposal__title">
                        {proposal.title}
                      </strong>
                      <p className="rn-proposal__summary">{proposal.summary}</p>
                      <pre className="rn-proposal__diff">
                        {proposal.diffBefore && (
                          <span className="rn-diff-del">- {proposal.diffBefore}{'\n'}</span>
                        )}
                        <span className="rn-diff-add">{proposal.diffAfter}</span>
                      </pre>

                      {proposal.status === 'pending' && (
                        <div className="rn-proposal__actions">
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() =>
                              onResolveProposal(
                                activeThread.id,
                                msg.id,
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
                              onResolveProposal(
                                activeThread.id,
                                msg.id,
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
            </article>
          )
        })}

        {isStreaming && (
          <div className="rn-assistant__streaming" role="status">
            <AgentIndicator
              agent={activeAgent?.id ?? 'claude'}
              status="streaming"
              size={14}
            />
            <span>{activeAgent?.name ?? 'The agent'} is working…</span>
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="rn-composer">
        {attachedMentions.length > 0 && (
          <div className="rn-composer__mentions" aria-label="Attached context">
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

        {mentionPickerOpen && (
          <div className="rn-composer__picker" onMouseDown={(e) => e.preventDefault()} role="listbox" aria-label="Attach context">
            <div className="rn-composer__picker-head">
              <span className="rn-eyebrow">// ATTACH CONTEXT (@)</span>
              <button
                type="button"
                className="rn-link-btn"
                onClick={() => setMentionPickerOpen(false)}
              >
                Done
              </button>
            </div>
            {findMentions(availableMentions, draft).map((mention) => {
              const selected = attachedMentions.some((m) => m.id === mention.id)
              return (
                <button
                  key={mention.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`rn-composer__picker-item ${selected ? 'is-selected' : ''}`.trim()}
                  onClick={() => toggleMention(mention)}
                >
                  <span className="rn-composer__picker-kind">{mention.kind}</span>
                  <span className="rn-composer__picker-label">{mention.label}</span>
                  <span className="rn-composer__picker-meta">{mention.meta}</span>
                </button>
              )
            })}
          </div>
        )}

        <textarea
          rows={3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleComposerKeyDown}
          disabled={!activeAgent?.installed}
          placeholder={
            activeAgent?.installed
              ? 'Ask agent… Type @ to attach notes, tasks, or schedule'
              : `${activeAgent?.command ?? 'agent'} CLI is not installed`
          }
          aria-label="Prompt local AI agent"
          className="rn-composer__input"
        />

        <div className="rn-composer__foot">
          <button
            type="button"
            className={`rn-composer__ctx-btn ${mentionPickerOpen ? 'is-active' : ''}`.trim()}
            onClick={() => setMentionPickerOpen((v) => !v)}
            aria-expanded={mentionPickerOpen}
          >
            <Icon name="at" size={13} />
            <span>Context</span>
          </button>

          <span className="rn-composer__hint">⌘↵ Send</span>

          {isStreaming ? (
            <Button
              size="sm"
              variant="danger"
              leadingIcon={<Icon name="stop" size={12} />}
              onClick={onStopStreaming}
            >
              Stop
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              disabled={!draft.trim() || !activeAgent?.installed}
              leadingIcon={<Icon name="send" size={12} />}
              onClick={submitPrompt}
            >
              Send
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
