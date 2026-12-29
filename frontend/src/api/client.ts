import { isTauri } from '@tauri-apps/api/core'
import type { Client } from './contracts'

/** The desktop service inside the app, or sample data in memory when the page runs in a browser. */
export const client: Client = isTauri()
  ? (await import('./adapters/tauri')).tauriClient
  : (await import('./adapters/mock')).mockClient
