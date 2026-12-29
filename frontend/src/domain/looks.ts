import type { Look } from '../design/types'

export const COLORS = ['cobalt', 'sky', 'teal', 'green', 'amber', 'orange', 'red', 'pink', 'violet', 'slate'] as const
export type LookColor = (typeof COLORS)[number]

/** Icons for spaces and folders. Each comes with a color that fits, until another one is picked. */
export const LOOKS: { icon: string; label: string; color: LookColor }[] = [
  { icon: 'school', label: 'School', color: 'amber' },
  { icon: 'developer', label: 'Developer', color: 'teal' },
  { icon: 'finance', label: 'Finance', color: 'green' },
  { icon: 'work', label: 'Work', color: 'cobalt' },
  { icon: 'home', label: 'Home', color: 'orange' },
  { icon: 'health', label: 'Health', color: 'red' },
  { icon: 'books', label: 'Books', color: 'violet' },
  { icon: 'ideas', label: 'Ideas', color: 'amber' },
  { icon: 'science', label: 'Science', color: 'sky' },
  { icon: 'design', label: 'Design', color: 'pink' },
  { icon: 'music', label: 'Music', color: 'violet' },
  { icon: 'photo', label: 'Photos', color: 'sky' },
  { icon: 'travel', label: 'Travel', color: 'teal' },
  { icon: 'food', label: 'Food', color: 'orange' },
  { icon: 'shopping', label: 'Shopping', color: 'pink' },
  { icon: 'people', label: 'People', color: 'cobalt' },
  { icon: 'goals', label: 'Goals', color: 'red' },
  { icon: 'games', label: 'Games', color: 'violet' },
  { icon: 'private', label: 'Private', color: 'slate' },
  { icon: 'archive', label: 'Archive', color: 'slate' },
]

export const iconOf = (look: Partial<Look>) => (LOOKS.some((l) => l.icon === look.icon) ? look.icon! : null)
export const colorOf = (look: Partial<Look>) => ((COLORS as readonly string[]).includes(look.color ?? '') ? look.color! : null)
