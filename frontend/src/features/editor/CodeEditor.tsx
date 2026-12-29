import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from '@codemirror/commands'
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { Annotation, Compartment, EditorState, Prec } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { blankLine, livePreview, type LiveOptions } from './livePreview'

export interface CodeEditorHandle {
  /** Puts text at the cursor. A block gets lines of its own. */
  insert(text: string, block?: boolean): void
  /** Puts `mark` around the selection, or takes it away */
  wrap(mark: string): void
  /** Starts the selected lines with `prefix`, or takes it away. Another prefix makes room for it. */
  prefix(prefix: string): void
  /** Makes the selection a code block */
  code(): void
  /** Where the cursor is on the screen */
  cursor(): { left: number; top: number; bottom: number } | null
  focus(): void
  focusEnd(): void
}

export interface CodeEditorProps extends Omit<LiveOptions, 'knownTitles'> {
  ref?: Ref<CodeEditorHandle>
  value: string
  live: boolean
  readOnly: boolean
  knownTitles: Set<string>
  onChange: (value: string) => void
  onSlash: () => void
  onWiki: () => void
  /** Stores dropped or pasted files and returns the Markdown for them */
  onFiles: (files: File[]) => Promise<string>
}

const fromOutside = Annotation.define<boolean>()

const theme = EditorView.theme({
  '&': { color: 'inherit', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { padding: 0, caretColor: 'var(--electric)' },
  '.cm-line': { padding: 0 },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit', overflow: 'visible' },
  '.cm-placeholder': { color: 'var(--muted)' },
})

const wrap = (mark: string) => (view: EditorView) => {
  const { from, to } = view.state.selection.main
  const size = mark.length
  const wrapped = view.state.sliceDoc(from - size, from) === mark && view.state.sliceDoc(to, to + size) === mark
  view.dispatch(
    wrapped
      ? { changes: [{ from: from - size, to: from }, { from: to, to: to + size }] }
      : { changes: [{ from, insert: mark }, { from: to, insert: mark }], selection: { anchor: from + size, head: to + size } },
  )
  return true
}

const PREFIX = /^(\s*)(#{1,6} |> |[-*+] \[[ xX]\] |[-*+] |\d+\. )?/

function setPrefix(view: EditorView, prefix: string) {
  const { state } = view
  const { from, to } = state.selection.main
  const lines = []
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) lines.push(state.doc.line(n))
  // Empty lines between paragraphs stay empty
  const used = lines.length > 1 ? lines.filter((l) => l.text.trim()) : lines
  const parts = used.map((line) => {
    const [, indent, old = ''] = PREFIX.exec(line.text)!
    return { from: line.from + indent.length, old }
  })
  const remove = parts.every((p) => p.old === prefix)
  const changes = state.changes(parts.map((p) => ({ from: p.from, to: p.from + p.old.length, insert: remove ? '' : prefix })))
  view.dispatch({ changes, selection: state.selection.map(changes, 1), scrollIntoView: true })
}

function makeCode(view: EditorView) {
  const { state } = view
  const { from, to } = state.selection.main
  const [start, end] = [state.doc.lineAt(from).from, state.doc.lineAt(to).to]
  const text = state.sliceDoc(start, end)
  view.dispatch({
    changes: { from: start, to: end, insert: '```\n' + text + '\n```' },
    selection: { anchor: start + 4 + text.length },
    scrollIntoView: true,
  })
}

/** The part of the text that differs, so the cursor and the undo steps stay where they are */
function difference(before: string, after: string) {
  const most = Math.min(before.length, after.length)
  let from = 0
  while (from < most && before[from] === after[from]) from++
  let tail = 0
  while (tail < most - from && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++
  return { from, to: before.length - tail, insert: after.slice(from, after.length - tail) }
}

export function CodeEditor(props: CodeEditorProps) {
  const { ref, value, live, readOnly, knownTitles } = props
  const root = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const latest = useRef(props)
  latest.current = props
  const setup = useRef({ preview: new Compartment(), access: new Compartment() })

  const preview = () =>
    latest.current.live
      ? livePreview({
          knownTitles: () => latest.current.knownTitles,
          imageUrl: (id) => latest.current.imageUrl(id),
          onOpenWikiLink: (title) => latest.current.onOpenWikiLink(title),
          onSelectTag: (tag) => latest.current.onSelectTag(tag),
          onOpenUrl: (url) => latest.current.onOpenUrl(url),
        })
      : []
  const access = () => [EditorState.readOnly.of(latest.current.readOnly), EditorView.editable.of(!latest.current.readOnly)]

  const insert = (text: string, block = false) => {
    const editor = view.current
    if (!editor) return
    const { from, to } = editor.state.selection.main
    let put = text
    if (block) {
      const line = editor.state.doc.lineAt(from)
      const before = editor.state.sliceDoc(line.from, from).trim() ? '\n' : ''
      const after = editor.state.sliceDoc(to, editor.state.doc.lineAt(to).to).trim() ? '\n' : ''
      put = before + text + after
    }
    editor.dispatch({ changes: { from, to, insert: put }, selection: { anchor: from + put.length }, scrollIntoView: true })
    editor.focus()
  }

  const run = (change: (editor: EditorView) => unknown) => {
    if (!view.current || latest.current.readOnly) return
    change(view.current)
    view.current.focus()
  }

  useImperativeHandle(ref, () => ({
    insert,
    wrap: (mark) => run(wrap(mark)),
    prefix: (prefix) => run((editor) => setPrefix(editor, prefix)),
    code: () => run(makeCode),
    cursor: () => view.current?.coordsAtPos(view.current.state.selection.main.head) ?? null,
    focus: () => view.current?.focus(),
    focusEnd: () => run((editor) => editor.dispatch({ selection: { anchor: editor.state.doc.length } })),
  }))

  useEffect(() => {
    const files = (list: FileList | undefined) => {
      const found = [...(list ?? [])]
      if (!found.length || latest.current.readOnly) return false
      void latest.current.onFiles(found).then((text) => text && insert(text))
      return true
    }
    const editor = new EditorView({
      parent: root.current!,
      state: EditorState.create({
        doc: latest.current.value,
        extensions: [
          history(),
          markdown({ base: markdownLanguage, addKeymap: false }),
          Prec.high(keymap.of(markdownKeymap)),
          keymap.of([
            { key: 'Mod-b', run: wrap('**') },
            { key: 'Mod-i', run: wrap('*') },
            { key: 'Tab', run: indentMore },
            { key: 'Shift-Tab', run: indentLess },
            ...historyKeymap,
            // ⌘↵ belongs to the app
            ...defaultKeymap.filter((k) => k.key !== 'Mod-Enter'),
          ]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': 'Note text', spellcheck: 'true' }),
          placeholder('Write, or type / for blocks and [[ for links'),
          theme,
          setup.current.preview.of(preview()),
          setup.current.access.of(access()),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged || u.transactions.some((t) => t.annotation(fromOutside))) return
            latest.current.onChange(u.state.doc.toString())
          }),
          EditorView.inputHandler.of((editor, from, to, text) => {
            if (text === '/' && from === to && blankLine(editor.state)) {
              latest.current.onSlash()
              return true
            }
            if (text === '[' && from === to && editor.state.sliceDoc(from - 1, from) === '[') {
              editor.dispatch({ changes: { from: from - 1, to } })
              latest.current.onWiki()
              return true
            }
            return false
          }),
          EditorView.domEventHandlers({
            paste: (e) => files(e.clipboardData?.files) && (e.preventDefault(), true),
            drop: (e, editor) => {
              const at = editor.posAtCoords({ x: e.clientX, y: e.clientY })
              if (!e.dataTransfer?.files.length) return false
              e.preventDefault()
              if (at !== null) editor.dispatch({ selection: { anchor: at } })
              return files(e.dataTransfer.files)
            },
          }),
        ],
      }),
    })
    view.current = editor
    return () => editor.destroy()
  }, [])

  useEffect(() => {
    const editor = view.current
    const shown = editor?.state.doc.toString()
    if (!editor || shown === undefined || shown === value) return
    editor.dispatch({ changes: difference(shown, value), annotations: fromOutside.of(true) })
  }, [value])

  useEffect(() => view.current?.dispatch({ effects: setup.current.preview.reconfigure(preview()) }), [live, knownTitles])
  useEffect(() => view.current?.dispatch({ effects: setup.current.access.reconfigure(access()) }), [readOnly])

  return <div ref={root} className={live ? 'rn-editor__prose rn-cm rn-cm--live' : 'rn-cm rn-cm--source'} />
}
