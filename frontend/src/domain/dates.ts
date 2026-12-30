/* Days are plain strings like 2026-12-29, so no time zone can move them. */

const at = (day: string) => new Date(day + 'T00:00:00Z')
const iso = (date: Date) => date.toISOString().slice(0, 10)
const show = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(at(day))

export const systemTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

/** Date and time on the wall clock of a zone, like 2026-12-29T09:30 */
export function wallClock(moment: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, dateStyle: 'short', timeStyle: 'short' }).format(moment)
  return parts.replace(' ', 'T')
}

export const todayIn = (timezone: string, moment = new Date()) => wallClock(moment, timezone).slice(0, 10)

/** The moment a wall clock in the zone shows this time */
export function momentOf(day: string, time: string, timezone: string): Date {
  const wanted = Date.parse(`${day}T${time}:00Z`)
  let guess = wanted
  for (let i = 0; i < 2; i++) guess += wanted - Date.parse(wallClock(new Date(guess), timezone) + ':00Z')
  return new Date(guess)
}

export function addDays(day: string, count: number): string {
  const date = at(day)
  date.setUTCDate(date.getUTCDate() + count)
  return iso(date)
}

/** The same day of another month, or its last day when the month is shorter */
export function addMonths(day: string, count: number): string {
  const first = at(day.slice(0, 8) + '01')
  first.setUTCMonth(first.getUTCMonth() + count)
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(Number(day.slice(8)), last))
  return iso(first)
}

export const daysBetween = (from: string, to: string) => Math.round((at(to).getTime() - at(from).getTime()) / 86_400_000)

export const monday = (day: string) => addDays(day, -((at(day).getUTCDay() + 6) % 7))

export function weekNumber(day: string): number {
  const thursday = addDays(monday(day), 3)
  return Math.floor(daysBetween(thursday.slice(0, 5) + '01-01', thursday) / 7) + 1
}

export const longDate = (day: string) => show(day, { weekday: 'long', month: 'long', day: 'numeric' })
export const monthTitle = (day: string) => show(day, { month: 'long', year: 'numeric' })
export const weekdayShort = (day: string) => show(day, { weekday: 'short' }).toUpperCase()

export function dayLabel(day: string, today: string): string {
  const distance = daysBetween(today, day)
  if (distance === 0) return 'Today'
  if (distance === 1) return 'Tomorrow'
  if (distance === -1) return 'Yesterday'
  if (distance > 1 && distance < 7) return show(day, { weekday: 'long' })
  return show(day, { month: 'short', day: 'numeric', year: day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })
}

export function agoLabel(moment: string, timezone: string): string {
  const minutes = Math.floor((Date.now() - Date.parse(moment)) / 60_000)
  if (minutes < 1) return 'Now'
  if (minutes < 60) return `${minutes}m ago`
  const day = wallClock(new Date(moment), timezone)
  const today = todayIn(timezone)
  return day.slice(0, 10) === today ? `${Math.floor(minutes / 60)}h ago` : dayLabel(day.slice(0, 10), today)
}

const COMMON = ['Europe/Istanbul', 'Europe/Berlin', 'UTC', 'America/New_York']
export const timezoneOptions = (...current: string[]) => [...new Set([...COMMON, systemTimezone(), ...current])]
