import { useEffect, useState, type ReactNode } from 'react'
import { titleKey } from '../../domain/text'
import { useVisuals } from '../../components/layout/AppShell'

export interface MarkdownBlocksProps {
  content: string
  /** Leaves out a first heading, for places that already show the title */
  skipTitle?: boolean
  readOnly?: boolean
  /** Title keys of the notes that exist. Without it every wiki link counts as existing. */
  knownTitles?: Set<string>
  imageUrl?: (attachmentId: string) => Promise<string>
  onToggleLine?: (line: number, done: boolean) => void
  onOpenWikiLink?: (title: string) => void
  onSelectTag?: (tag: string) => void
  onOpenUrl?: (url: string) => void
}

const INLINE =
  /!\[([^\]\n]*)\]\(<?([^)\n>]*)>?\)|\[\[([^\n]+?)\]\]|\[([^\]\n]+)\]\(<?([^)\n>]*)>?\)|`([^`\n]+)`|\*\*(.+?)\*\*|~~(.+?)~~|\*([^\s*](?:[^*\n]*[^\s*])?)\*|_([^\s_](?:[^_\n]*[^\s_])?)_|#([\p{L}\p{N}_/-]*\p{L}[\p{L}\p{N}_/-]*)|(https?:\/\/[^\s<>)]+)/gu

export const attachmentId = (url: string) => (url.startsWith('attachment:') ? url.slice(11) : null)

function Picture({ alt, url, load }: { alt: string; url: string; load?: MarkdownBlocksProps['imageUrl'] }) {
  const id = attachmentId(url)
  const [src, setSrc] = useState(id ? '' : url)
  useEffect(() => {
    let live = true
    if (id && load) load(id).then((found) => live && setSrc(found), () => {})
    return () => void (live = false)
  }, [id, load])
  return src ? <img className="rn-md-image" src={src} alt={alt} /> : <span className="rn-mono-note">{alt}</span>
}

export function MarkdownBlocks(props: MarkdownBlocksProps) {
  const { content, skipTitle, readOnly, knownTitles, imageUrl, onToggleLine, onOpenWikiLink, onSelectTag, onOpenUrl } = props
  const { Icon } = useVisuals()
  const [copied, setCopied] = useState<number | null>(null)

  const inline = (text: string, key: string): ReactNode[] => {
    const out: ReactNode[] = []
    let last = 0
    for (const m of text.matchAll(INLINE)) {
      const at = m.index
      const before = text[at - 1] ?? ' '
      const id = `${key}-${at}`
      const [whole, alt, src, wiki, label, href, code, bold, strike, star, under, tag, bare] = m
      // Letters right before a tag or an underscore make it part of a word
      if ((tag && !/[\s(]/.test(before)) || (under && /[\p{L}\p{N}]/u.test(before))) continue
      out.push(text.slice(last, at))
      last = at + whole.length
      if (src !== undefined) out.push(<Picture key={id} alt={alt} url={src} load={imageUrl} />)
      else if (wiki) {
        const [target, alias] = wiki.split('|')
        const title = target.split('#')[0].trim()
        const known = !knownTitles || knownTitles.has(titleKey(title))
        out.push(
          <button
            key={id}
            type="button"
            className={`rn-wikilink-pill ${known ? '' : 'is-unresolved'}`.trim()}
            title={known ? `Open "${title}"` : `Create "${title}"`}
            onClick={() => onOpenWikiLink?.(title)}
          >
            [[{alias ?? target}]]
          </button>,
        )
      } else if (label || bare) {
        const url = href ?? bare
        out.push(
          <a
            key={id}
            href={url}
            className="rn-md-link"
            onClick={(e) => {
              e.preventDefault()
              onOpenUrl?.(url)
            }}
          >
            {label ? inline(label, id) : bare}
          </a>,
        )
      } else if (code) out.push(<code key={id} className="rn-md-inline-code">{code}</code>)
      else if (bold) out.push(<strong key={id}>{inline(bold, id)}</strong>)
      else if (strike) out.push(<s key={id}>{inline(strike, id)}</s>)
      else if (star || under) out.push(<em key={id}>{inline(star ?? under, id)}</em>)
      else
        out.push(
          <button key={id} type="button" className="rn-md-hashtag" onClick={() => onSelectTag?.(tag)}>
            {whole}
          </button>,
        )
    }
    out.push(text.slice(last))
    return out
  }

  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\||\|$/g, '')
      // The bar of [[Note|alias]] does not end a cell
      .split(/\|(?![^[\]]*\]\])/)
      .map((c) => c.trim())

  const lines = content.split('\n')
  const blocks: ReactNode[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const key = `l${i}`
    if (!line.trim() || (skipTitle && i === 0 && line.startsWith('# '))) continue

    if (line.trim().startsWith('```')) {
      const start = i
      while (++i < lines.length && !lines[i].trim().startsWith('```'));
      const code = lines.slice(start + 1, i).join('\n')
      blocks.push(
        <div key={key} className="rn-md-codeblock">
          <div className="rn-md-codeblock__bar">
            <span className="rn-md-codeblock__lang">{line.trim().slice(3).trim() || 'text'}</span>
            <button
              type="button"
              className="rn-link-btn"
              onClick={() => {
                void navigator.clipboard?.writeText(code)
                setCopied(start)
                window.setTimeout(() => setCopied(null), 1400)
              }}
            >
              {copied === start ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre>
            <code>{code}</code>
          </pre>
        </div>,
      )
      continue
    }

    if (line.trim().startsWith('|') && /^\s*\|?[\s:|-]*--[\s:|-]*$/.test(lines[i + 1] ?? '')) {
      const head = cells(line)
      const rows: string[][] = []
      i++
      while (lines[i + 1]?.trim().startsWith('|')) rows.push(cells(lines[++i]))
      blocks.push(
        <div key={key} className="rn-md-table-wrap">
          <table className="rn-md-table">
            <thead>
              <tr>{head.map((c, x) => <th key={x}>{inline(c, `${key}-h${x}`)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, y) => (
                <tr key={y}>{row.map((c, x) => <td key={x}>{inline(c, `${key}-${y}-${x}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      const level = Math.min(heading[1].length, 3)
      const Tag = level === 3 ? 'h3' : 'h2'
      blocks.push(<Tag key={key} className={`rn-md-h${level}`}>{inline(heading[2], key)}</Tag>)
      continue
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(<hr key={key} className="rn-md-rule" />)
      continue
    }
    if (/^\s*>/.test(line)) {
      const start = i
      while (/^\s*>/.test(lines[i + 1] ?? '')) i++
      blocks.push(
        <blockquote key={key} className="rn-md-quote">
          {lines.slice(start, i + 1).map((l, n) => (
            <div key={n}>{inline(l.replace(/^\s*>\s?/, ''), `${key}-${n}`)}</div>
          ))}
        </blockquote>,
      )
      continue
    }

    const item = /^(\s*)([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line)
    if (item) {
      const [, indent, mark, box, text] = item
      const style = indent ? { marginLeft: `${indent.replace(/\t/g, '  ').length * 10}px` } : undefined
      if (box === undefined) {
        blocks.push(
          <div key={key} className="rn-md-list-item" style={style}>
            <span className="rn-md-list-bullet" aria-hidden="true">{/\d/.test(mark) ? mark : '•'}</span>
            <span>{inline(text, key)}</span>
          </div>,
        )
        continue
      }
      const done = box !== ' '
      const at = i
      blocks.push(
        <div key={key} className={`rn-md-task ${done ? 'is-checked' : ''}`.trim()} style={style}>
          <button
            type="button"
            role="checkbox"
            disabled={readOnly || !onToggleLine}
            aria-checked={done}
            aria-label={`Toggle task: ${text}`}
            className={`rn-checkbox ${done ? 'is-checked' : ''}`.trim()}
            onClick={() => onToggleLine?.(at, !done)}
          >
            {done && <Icon name="check" size={11} />}
          </button>
          <span className="rn-md-task__text">{inline(text, key)}</span>
        </div>,
      )
      continue
    }

    blocks.push(<p key={key} className="rn-md-p">{inline(line, key)}</p>)
  }
  return <>{blocks}</>
}
