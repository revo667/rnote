/* Shows Markdown as formatted text while it is edited. The marks come back where the cursor is. */

import { syntaxTree } from '@codemirror/language'
import type { EditorState, Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { titleKey } from '../../domain/text'
import { attachmentId } from './MarkdownBlocks'

export interface LiveOptions {
  knownTitles: () => Set<string>
  imageUrl: (attachmentId: string) => Promise<string>
  onOpenWikiLink: (title: string) => void
  onSelectTag: (tag: string) => void
  onOpenUrl: (url: string) => void
}

class Checkbox extends WidgetType {
  constructor(readonly done: boolean) {
    super()
  }
  eq(other: Checkbox) {
    return other.done === this.done
  }
  toDOM(view: EditorView) {
    const box = document.createElement('button')
    box.type = 'button'
    box.className = `rn-checkbox rn-cm-checkbox${this.done ? ' is-checked' : ''}`
    box.setAttribute('role', 'checkbox')
    box.setAttribute('aria-checked', String(this.done))
    box.setAttribute('aria-label', 'Toggle task')
    if (this.done) {
      box.innerHTML = '<svg width="11" height="11" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" aria-hidden="true"><path d="M4.5 10.5l3.5 3.5 7.5-7.5"/></svg>'
    }
    box.onmousedown = (e) => e.preventDefault()
    box.onclick = () => {
      if (view.state.readOnly) return
      const at = view.posAtDOM(box)
      view.dispatch({ changes: { from: at + 1, to: at + 2, insert: this.done ? ' ' : 'x' } })
    }
    return box
  }
}

class Bullet extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const dot = document.createElement('span')
    dot.className = 'rn-md-list-bullet'
    dot.textContent = '•'
    return dot
  }
}

class WikiLink extends WidgetType {
  constructor(
    readonly title: string,
    readonly label: string,
    readonly known: boolean,
    readonly open: (title: string) => void,
  ) {
    super()
  }
  eq(o: WikiLink) {
    return o.title === this.title && o.label === this.label && o.known === this.known
  }
  toDOM() {
    const pill = document.createElement('button')
    pill.type = 'button'
    pill.className = `rn-wikilink-pill${this.known ? '' : ' is-unresolved'}`
    pill.title = this.known ? `Open "${this.title}"` : `Create "${this.title}"`
    pill.textContent = `[[${this.label}]]`
    pill.onmousedown = (e) => e.preventDefault()
    pill.onclick = () => this.open(this.title)
    return pill
  }
}

class Picture extends WidgetType {
  constructor(
    readonly url: string,
    readonly alt: string,
    readonly load: (id: string) => Promise<string>,
  ) {
    super()
  }
  eq(o: Picture) {
    return o.url === this.url && o.alt === this.alt
  }
  toDOM(view: EditorView) {
    const img = document.createElement('img')
    img.className = 'rn-md-image'
    img.alt = this.alt
    img.onload = () => view.requestMeasure()
    const id = attachmentId(this.url)
    if (id) void this.load(id).then((src) => (img.src = src), () => {})
    else img.src = this.url
    return img
  }
}

const LINE_CLASS: Record<string, string> = {
  ATXHeading1: 'rn-md-h1',
  ATXHeading2: 'rn-md-h2',
  ATXHeading3: 'rn-md-h3',
  ATXHeading4: 'rn-md-h3',
  ATXHeading5: 'rn-md-h3',
  ATXHeading6: 'rn-md-h3',
  Blockquote: 'rn-md-quote',
  FencedCode: 'rn-cm-code',
  Table: 'rn-cm-table',
}
const MARK_CLASS: Record<string, string> = {
  Emphasis: 'rn-cm-em',
  StrongEmphasis: 'rn-cm-strong',
  Strikethrough: 'rn-cm-strike',
  InlineCode: 'rn-md-inline-code',
}
// Marks that belong to the text next to them, hidden together with it
const INLINE_MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark'])
const hide = Decoration.replace({})
const WIKI = /\[\[([^\n]+?)\]\]/g
const TAG = /(^|[\s(])#([\p{L}\p{N}_/-]*\p{L}[\p{L}\p{N}_/-]*)/gu

function build(view: EditorView, options: LiveOptions): DecorationSet {
  const { state } = view
  const found: Range<Decoration>[] = []
  const known = options.knownTitles()
  const editing = view.hasFocus && !state.readOnly
  const touches = (from: number, to: number) => editing && state.selection.ranges.some((r) => r.from <= to && r.to >= from)
  const onLine = (pos: number) => {
    const line = state.doc.lineAt(pos)
    return touches(line.from, line.to)
  }
  const add = (from: number, to: number, decoration: Decoration) => {
    if (from < to) found.push(decoration.range(from, to))
  }
  const lineClass = (from: number, to: number, name: string) => {
    for (let n = state.doc.lineAt(from).number; n <= state.doc.lines; n++) {
      const line = state.doc.line(n)
      if (line.from > to) break
      if (view.visibleRanges.some((r) => line.from <= r.to && line.to >= r.from)) found.push(Decoration.line({ class: name }).range(line.from))
    }
  }

  for (const { from, to } of view.visibleRanges) {
    const code: [number, number][] = []
    const links: [number, number][] = []
    const text = state.sliceDoc(from, to)
    for (const m of text.matchAll(WIKI)) links.push([from + m.index, from + m.index + m[0].length])
    const inWiki = (pos: number) => links.some(([a, b]) => pos >= a && pos < b)

    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        const { name } = node
        if (inWiki(node.from) && name !== 'Paragraph') return
        if (LINE_CLASS[name]) lineClass(node.from, node.to, LINE_CLASS[name])
        if (name === 'FencedCode' || name === 'InlineCode' || name === 'CodeBlock') code.push([node.from, node.to])
        if (MARK_CLASS[name]) add(node.from, node.to, Decoration.mark({ class: MARK_CLASS[name] }))

        if (name === 'HeaderMark' && !onLine(node.from)) {
          const space = state.sliceDoc(node.to, node.to + 1) === ' ' ? 1 : 0
          add(node.from, node.to + space, hide)
        } else if (name === 'QuoteMark' && !onLine(node.from)) {
          const space = state.sliceDoc(node.to, node.to + 1) === ' ' ? 1 : 0
          add(node.from, node.to + space, hide)
        } else if (INLINE_MARKS.has(name)) {
          const parent = node.node.parent
          if (parent && parent.name !== 'FencedCode' && !touches(parent.from, parent.to)) add(node.from, node.to, hide)
        } else if (name === 'ListMark') {
          const item = node.node.parent
          const task = item?.getChild('Task')
          if (onLine(node.from)) return
          if (task) add(node.from, task.from, hide)
          else if (item?.parent?.name === 'BulletList') add(node.from, node.to, Decoration.replace({ widget: new Bullet() }))
        } else if (name === 'TaskMarker') {
          const done = /x/i.test(state.sliceDoc(node.from, node.to))
          if (!touches(node.from, node.to - 1)) add(node.from, node.to, Decoration.replace({ widget: new Checkbox(done) }))
          if (done) add(node.to, state.doc.lineAt(node.from).to, Decoration.mark({ class: 'rn-cm-done' }))
        } else if (name === 'Link' || name === 'Image') {
          const url = node.node.getChild('URL')
          if (!url) return
          const href = state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '')
          const marks = node.node.getChildren('LinkMark')
          if (name === 'Image') {
            const alt = state.sliceDoc(marks[0].to, marks[1]?.from ?? marks[0].to)
            if (!touches(node.from, node.to)) add(node.from, node.to, Decoration.replace({ widget: new Picture(href, alt, options.imageUrl) }))
            return false
          }
          add(node.from, node.to, Decoration.mark({ class: 'rn-md-link', attributes: { 'data-url': href } }))
          if (!touches(node.from, node.to) && marks[1]) {
            add(marks[0].from, marks[0].to, hide)
            add(marks[1].from, node.to, hide)
          }
        }
      },
    })

    const inCode = (pos: number) => code.some(([a, b]) => pos >= a && pos < b)
    for (const [a, b] of links) {
      if (inCode(a) || touches(a, b)) continue
      const [target, alias] = state.sliceDoc(a + 2, b - 2).split('|')
      const title = target.split('#')[0].trim()
      add(a, b, Decoration.replace({ widget: new WikiLink(title, alias ?? target, known.has(titleKey(title)), options.onOpenWikiLink) }))
    }
    for (const m of text.matchAll(TAG)) {
      const at = from + m.index + m[1].length
      if (!inCode(at) && !inWiki(at)) add(at, at + m[2].length + 1, Decoration.mark({ class: 'rn-md-hashtag', attributes: { 'data-tag': m[2] } }))
    }
  }
  return Decoration.set(found, true)
}

export function livePreview(options: LiveOptions) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = build(view, options)
      }
      update(u: ViewUpdate) {
        const parsed = syntaxTree(u.startState) !== syntaxTree(u.state)
        if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged || parsed || u.transactions.some((t) => t.reconfigured)) {
          this.decorations = build(u.view, options)
        }
      }
    },
    {
      decorations: (plugin) => plugin.decorations,
      eventHandlers: {
        // A plain click puts the cursor there, ⌘ click follows
        mousedown(event) {
          if (!event.metaKey && !event.ctrlKey) return false
          const target = (event.target as HTMLElement).closest<HTMLElement>('[data-url], [data-tag]')
          if (!target) return false
          event.preventDefault()
          if (target.dataset.url) options.onOpenUrl(target.dataset.url)
          else options.onSelectTag(target.dataset.tag!)
          return true
        },
      },
    },
  )
}

/** The line is empty apart from what was just typed */
export const blankLine = (state: EditorState) => state.doc.lineAt(state.selection.main.head).text.trim() === ''
