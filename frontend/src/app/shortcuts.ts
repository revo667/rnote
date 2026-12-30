import type { ShortcutBinding } from '../design/types'

export const SHORTCUTS: ShortcutBinding[] = [
  { id: 'sc-settings', category: 'Navigation', label: 'Open Settings', keys: ['⌘', ','] },
  { id: 'sc-palette', category: 'Navigation', label: 'Open Command Palette', keys: ['⌘', 'K'] },
  { id: 'sc-today', category: 'Navigation', label: 'Go to Today', keys: ['⌘', '1'] },
  { id: 'sc-notes', category: 'Navigation', label: 'Go to Notes & Editor', keys: ['⌘', '2'] },
  { id: 'sc-tasks', category: 'Navigation', label: 'Go to Tasks', keys: ['⌘', '3'] },
  { id: 'sc-calendar', category: 'Navigation', label: 'Go to Calendar', keys: ['⌘', '4'] },
  { id: 'sc-ai-view', category: 'Navigation', label: 'Go to AI Workspace', keys: ['⌘', '5'] },
  { id: 'sc-planning', category: 'Navigation', label: 'Go to Planning', keys: ['⌘', '6'] },
  { id: 'sc-search', category: 'Navigation', label: 'Go to Full-Text Search', keys: ['⌘', '⇧', 'F'] },
  { id: 'sc-explorer', category: 'Panels', label: 'Toggle Explorer Panel', keys: ['⌘', '\\'] },
  { id: 'sc-assistant', category: 'Panels', label: 'Toggle AI Assistant Panel', keys: ['⌘', 'J'] },
  { id: 'sc-focus', category: 'Panels', label: 'Toggle Distraction-Free Focus Mode', keys: ['⌘', '⇧', 'Enter'] },
  { id: 'sc-new-note', category: 'Editor', label: 'Create New Note', keys: ['⌘', 'N'] },
  { id: 'sc-quick-switch', category: 'Editor', label: 'Switch to Another Note', keys: ['⌘', 'P'] },
  { id: 'sc-slash', category: 'Editor', label: 'Insert Block via Slash Menu', keys: ['/'] },
  { id: 'sc-wikilink', category: 'Editor', label: 'Link Note via Wiki Syntax', keys: ['[', '['] },
  { id: 'sc-new-task', category: 'Tasks & Calendar', label: 'Quick Add Task', keys: ['⌘', '⇧', 'T'] },
  { id: 'sc-send-ai', category: 'AI Assistant', label: 'Send Prompt to Active Agent', keys: ['⌘', '↵'] },
  { id: 'sc-mention', category: 'AI Assistant', label: 'Attach Note, Task, or Event Context', keys: ['@'] },
]
