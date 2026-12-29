/* The rules here match backend/crates/core/src/text.rs. */

const FOLDS: Record<string, string> = {
  İ: 'i', I: 'i', ı: 'i', î: 'i', Î: 'i', ğ: 'g', Ğ: 'g', ü: 'u', Ü: 'u', û: 'u', Û: 'u',
  ş: 's', Ş: 's', ö: 'o', Ö: 'o', ç: 'c', Ç: 'c', â: 'a', Â: 'a',
}

/** Folds case and Turkish letters. The result has the same length, so positions stay valid. */
export function fold(text: string): string {
  return text.replace(/./gsu, (c) => {
    const lower = FOLDS[c] ?? c.toLowerCase()
    return lower.length === c.length ? lower : c
  })
}

export function matchesQuery(haystack: string, query: string): boolean {
  return fold(haystack).includes(fold(query.trim()))
}

/** Titles with the same key name the same note in a wiki link. */
export const titleKey = (title: string) => title.trim().replace(/[İIı]/g, 'i').toLowerCase()

export const cleanTitle = (title: string) => title.replace(/[[\]|#\p{Cc}]/gu, ' ').split(/\s+/).filter(Boolean).join(' ') || 'Untitled'

const TASK = /^(\s*[-*+]\s*\[)([ xX])(\]\s*)(\S.*)$/
const LINK = /\[\[([^\n]*?)\]\]/g
const TAG = /(^|[\s(])#([\p{L}\p{N}_/-]*\p{L}[\p{L}\p{N}_/-]*)/gu

const linkTarget = (inside: string) => inside.split(/[|#]/)[0].trim()

/** Lines outside code blocks, with their numbers */
function* proseLines(content: string): Generator<[number, string]> {
  let fenced = false
  for (const [i, line] of content.split('\n').entries()) {
    if (line.trimStart().startsWith('```')) fenced = !fenced
    else if (!fenced) yield [i, line]
  }
}

export function taskLines(content: string): { line: number; done: boolean; text: string }[] {
  const found = []
  for (const [line, text] of proseLines(content)) {
    const m = TASK.exec(text)
    if (m) found.push({ line, done: m[2] !== ' ', text: m[4].trim() })
  }
  return found
}

export function checkLine(content: string, line: number, done: boolean): string {
  const lines = content.split('\n')
  lines[line] = lines[line]?.replace(/\[[ xX]\]/, done ? '[x]' : '[ ]') ?? ''
  return lines.join('\n')
}

export const linkKeys = (content: string) => new Set([...content.matchAll(LINK)].map((m) => titleKey(linkTarget(m[1]))))

export const renameLinks = (content: string, oldKey: string, title: string) =>
  content.replace(LINK, (whole, inside: string) =>
    titleKey(linkTarget(inside)) === oldKey ? `[[${title}${inside.slice(inside.search(/[|#]|$/))}]]` : whole,
  )

export function tagsOf(content: string): string[] {
  const tags = new Map<string, string>()
  for (const [, line] of proseLines(content))
    for (const m of line.replace(/`[^`]*`/g, '').replace(LINK, '').matchAll(TAG)) if (!tags.has(fold(m[2]))) tags.set(fold(m[2]), m[2])
  return [...tags.values()]
}

/** Tags live in the text itself: a new one goes to a line of tags at the end. */
export function addTag(content: string, tag: string): string {
  const clean = tag.replace(/^#/, '').trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_/-]/gu, '')
  if (!/\p{L}/u.test(clean) || tagsOf(content).some((t) => fold(t) === fold(clean))) return content
  const base = content.trimEnd()
  const last = base.slice(base.lastIndexOf('\n') + 1)
  const onTagLine = last.length > 0 && last.split(/\s+/).every((w) => /^#[^#\s]+$/.test(w))
  return `${base}${onTagLine ? ' ' : base ? '\n\n' : ''}#${clean}\n`
}

export function removeTag(content: string, tag: string): string {
  const key = fold(tag)
  const lines = content.split('\n')
  for (const [i, line] of proseLines(content))
    lines[i] = line.replace(TAG, (whole, before: string, name: string) => (fold(name) === key ? before.trimEnd() : whole))
  return lines.join('\n')
}

/** Text as people read it, without Markdown marks */
export const plain = (text: string) =>
  text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(LINK, (_, inside: string) => inside.split('|').at(-1)!)
    .replace(/\*\*|~~|`/g, '')

export const taskTitle = (text: string) => plain(text).replace(TAG, '$1').replace(/\s+/g, ' ').trim() || text

export function excerptOf(content: string): string {
  let text = ''
  for (const [, line] of proseLines(content)) {
    if (/^\s*(\||#{1,6}\s*$|---+\s*$)/.test(line) || (!text && line.startsWith('# '))) continue
    text += ' ' + plain(line.replace(/^\s*(#{1,6}\s|>\s?|[-*+]\s(\[[ xX]\]\s)?|\d+\.\s)/, ''))
    if (text.length > 160) break
  }
  text = text.replace(/\s+/g, ' ').trim()
  return text.length > 150 ? text.slice(0, 150).trimEnd() + '…' : text
}

export const countWords = (content: string) => content.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)?.length ?? 0

/** Where `title` is written in plain text outside links and code, or null */
export function findMention(content: string, title: string): { from: number; to: number } | null {
  const needle = fold(title.trim())
  if (needle.length < 3) return null
  const hidden = content.replace(/```[\s\S]*?(```|$)|`[^`\n]*`|\[\[[^\n]*?\]\]|!?\[[^\]\n]*\]\([^)\n]*\)/g, (m) => '\0'.repeat(m.length))
  const text = fold(hidden)
  const letter = /[\p{L}\p{N}]/u
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) {
    const end = at + needle.length
    if (!letter.test(text[at - 1] ?? ' ') && !letter.test(text[end] ?? ' ')) return { from: at, to: end }
  }
  return null
}

export function linkMention(content: string, title: string): string {
  const at = findMention(content, title)
  if (!at) return content
  const written = content.slice(at.from, at.to)
  return `${content.slice(0, at.from)}[[${titleKey(written) === titleKey(title) ? written : `${title}|${written}`}]]${content.slice(at.to)}`
}

export function around(content: string, from: number): string {
  const line = content.slice(content.lastIndexOf('\n', from - 1) + 1).split('\n')[0]
  const text = plain(line).trim()
  return text.length > 160 ? text.slice(0, 160) + '…' : text
}
