import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { Changes, Client, ClientEvent, SearchHitRecord } from '../contracts'

const request = <T>(method: string, params?: unknown) => invoke<T>('request', { request: { method, params } })

export const tauriClient: Client = {
  desktop: true,
  load: () => request<Changes>('load'),
  write: (method, params) => request<Changes>(method, params),
  search: (query) => request<SearchHitRecord[]>('search', { query }),
  subscribe(listener) {
    const stops = [
      listen<Changes>('changes', (e) => listener({ type: 'changes', changes: e.payload })),
      listen<ClientEvent>('agent', (e) => listener(e.payload)),
      listen('quit', () => listener({ type: 'quit' })),
    ]
    return () => stops.forEach((stop) => void stop.then((off) => off()))
  },
  vaultPath: () => invoke('vault_path'),
  importNotes: (source, spaceId) => invoke('import_notes', { source, spaceId }),
  exportNote: (id) => invoke('export_note', { id }),
  exportVault: () => invoke('export_vault'),
  importIcs: (spaceId) => invoke('import_ics', { spaceId }),
  exportIcs: () => invoke('export_ics'),
  readAttachment: (id) => request<string>('readAttachment', { id }),
  openAttachment: (id) => invoke('open_attachment', { id }),
  openUrl: (url) => invoke('open_url', { url }),
  detectAgents: () => invoke('detect_agents'),
  chooseAgent: (agent) => invoke('choose_agent', { agent }),
  sendPrompt: (prompt) => invoke('send_prompt', { prompt }),
  stopPrompt: (threadId) => invoke('stop_prompt', { threadId }),
  quit: () => invoke('quit'),
}
