import type { UserPreferences } from '../design/types'
import { systemTimezone } from './dates'

export const defaultPreferences = (): UserPreferences => ({
  editorMaxWidth: 720,
  editorFontSize: 16,
  density: 'compact',
  reducedMotion: false,
  timezone: systemTimezone(),
  macosNotifications: true,
  reminderLeadMinutes: 15,
  agentWriteApproval: 'always_ask',
  vaultPath: '',
})
