import { useMemo, useState } from 'react'
import type { ThreadInput } from '../api/contracts'
import type { ComposerPrefill } from '../components/panels/AssistantPanel'
import type { AgentId, CalendarEventItem, ChatThread, ContextMention, NoteDocument, TaskItem } from '../design/types'
import { AGENT_NAMES, storeMention, toAgents, toThread } from '../domain/views'
import type { PlanItem } from '../features/planning/summary'
import * as vault from '../stores/vault'

const EVERYTHING: ContextMention[] = [
  { id: 'all-note', kind: 'note', label: 'All notes', meta: 'Starts the agent with the list of titles' },
  { id: 'all-task', kind: 'task', label: 'All open tasks', meta: 'The agent can list them' },
  { id: 'all-event', kind: 'event', label: 'Whole calendar', meta: 'The agent can look up dates' },
]
export const [ALL_NOTES, ALL_TASKS, ALL_EVENTS] = EVERYTHING

const newChat = (agentId: AgentId | null): Omit<ThreadInput, 'agentId'> & { agentId: AgentId | null } => ({
  id: crypto.randomUUID(),
  title: 'New chat',
  agentId,
  modelId: 'default',
  thinking: 'medium',
  pinned: false,
})

export const noteMention = (note: NoteDocument, spaceName = ''): ContextMention => ({ id: note.id, kind: 'note', label: note.title, meta: spaceName })

interface Context {
  spaceId: string
  timezone: string
  today: string
  threadId: string | null
  onThreadChange: (id: string) => void
  notes: NoteDocument[]
  tasks: TaskItem[]
  events: CalendarEventItem[]
  plans: PlanItem[]
  activeNoteId: string | null
}

/** The chat on screen. A new chat is stored with its first message. */
export function useAssistant({ spaceId, timezone, today, threadId, onThreadChange, notes, tasks, events, plans, activeNoteId }: Context) {
  const { threads: stored, agents: found, running, spaces } = vault.useVault()
  const [draft, setDraft] = useState(() => newChat(null))
  const [prefill, setPrefill] = useState<ComposerPrefill | null>(null)

  const plainAgents = useMemo(() => toAgents(found), [found])
  const usable = plainAgents.find((a) => a.installed && a.status !== 'offline') ?? plainAgents.find((a) => a.installed)
  const record = stored.find((t) => t.id === threadId)
  const chat: ThreadInput = record ?? { ...draft, agentId: draft.agentId ?? usable?.id ?? 'claude' }
  const agent = plainAgents.find((a) => a.id === chat.agentId)!
  const modelId = agent.models.some((m) => m.id === chat.modelId) ? chat.modelId : agent.defaultModelId
  const answer = running[chat.id]

  const threads = useMemo<ChatThread[]>(() => {
    const shown = stored.map((t) => toThread(t, timezone)).sort((a, b) => Number(b.pinned) - Number(a.pinned))
    if (!record) shown.unshift({ ...chat, updatedLabel: 'Now', messages: [] })
    return shown.map((t) => {
      const live = running[t.id]
      if (!live?.text && !live?.trace.length) return t
      const message = { id: 'answer', role: 'assistant' as const, author: AGENT_NAMES[t.agentId], timestamp: '', content: live.text, traceSteps: live.trace }
      return { ...t, messages: [...t.messages, message] }
    })
  }, [stored, timezone, record, draft, chat.agentId, running])

  const thread = threads.find((t) => t.id === chat.id)!
  const pending = thread.messages.reduce((n, m) => n + (m.proposals?.filter((p) => p.status === 'pending').length ?? 0), 0)
  const agents = plainAgents.map((a) => (a.id === chat.agentId && pending && a.installed ? { ...a, status: 'awaiting_approval' as const } : a))

  const change = (fields: Partial<ThreadInput>) => {
    if (record) void vault.saveThread({ ...record, ...fields })
    else setDraft({ ...draft, ...fields })
  }

  const mentions = useMemo(() => {
    const space = (id: string) => spaces.find((s) => s.id === id)?.name ?? ''
    const live = notes.filter((n) => !n.trashed).sort((a, b) => Number(b.id === activeNoteId) - Number(a.id === activeNoteId))
    const seen = new Set<string>()
    const coming = events.filter((e) => e.date >= today && !seen.has(e.eventId) && seen.add(e.eventId))
    return [
      ...EVERYTHING,
      ...live.map((n) => noteMention(n, space(n.spaceId))),
      ...tasks.filter((t) => !t.completed).map((t): ContextMention => ({ id: t.id, kind: 'task', label: t.title, meta: t.dueLabel ?? 'No date' })),
      ...coming.map((e): ContextMention => ({ id: e.eventId, kind: 'event', label: e.title, meta: `${e.date} · ${e.startTime}` })),
      ...plans.map((p): ContextMention => ({ id: p.id, kind: 'plan', label: p.title, meta: p.kind })),
    ]
  }, [notes, tasks, events, plans, spaces, activeNoteId, today])

  return {
    pending,
    agents,
    agentId: chat.agentId,
    /** Fills the composer and leaves sending to the user */
    suggest: (text: string, mentions: ContextMention[]) => setPrefill({ text, mentions }),
    props: {
      agents,
      threads,
      activeThreadId: chat.id,
      onSelectThread: onThreadChange,
      onNewThread: () => {
        const next = newChat(chat.agentId)
        setDraft({ ...next, modelId, thinking: chat.thinking })
        onThreadChange(next.id)
      },
      selectedAgentId: chat.agentId,
      onSelectAgent: (agentId: AgentId) => change({ agentId, modelId: plainAgents.find((a) => a.id === agentId)!.defaultModelId }),
      selectedModelId: modelId,
      onSelectModel: (id: string) => change({ modelId: id }),
      thinkingLevel: chat.thinking,
      onSelectThinking: (thinking: ThreadInput['thinking']) => change({ thinking }),
      availableMentions: mentions,
      isStreaming: Boolean(answer),
      prefill,
      onSendPrompt: (text: string, attached: ContextMention[]) => {
        onThreadChange(chat.id)
        void vault.sendPrompt({ ...chat, modelId }, spaceId, text, attached.map(storeMention))
      },
      onStopStreaming: () => vault.stopPrompt(chat.id),
      onResolveProposal: (_: string, messageId: string, proposalId: string, decision: 'approved' | 'dismissed') =>
        void vault.resolveProposals(messageId, proposalId, decision === 'approved'),
      onApproveAllProposals: (_: string, messageId: string) => void vault.resolveProposals(messageId, null, true),
    },
    togglePin: () => change({ pinned: !chat.pinned }),
  }
}
