import type { RefObject } from 'react'
import { useVisuals } from '../../components/layout/AppShell'
import type { CodeEditorHandle } from './CodeEditor'
import { TABLE_SNIPPET } from './snippets'

export interface EditorDockProps {
  editor: RefObject<CodeEditorHandle | null>
  /** A note without text offers ways to start. Later the dock only holds text styles. */
  empty: boolean
  onLink: () => void
  onMore: () => void
  onAskAI?: () => void
}

export function EditorDock({ editor, empty, onLink, onMore, onAskAI }: EditorDockProps) {
  const { Icon } = useVisuals()
  const prefix = (text: string) => () => editor.current?.prefix(text)
  const wrap = (mark: string) => () => editor.current?.wrap(mark)
  const table = () => editor.current?.insert(TABLE_SNIPPET, true)
  const code = () => editor.current?.code()

  if (empty) {
    const starts = [
      ...(onAskAI ? [{ label: 'Ask AI', icon: 'ai', run: onAskAI, main: true }] : []),
      { label: 'Heading', icon: 'notes', run: prefix('# ') },
      { label: 'To-do list', icon: 'tasks', run: prefix('- [ ] ') },
      { label: 'Table', icon: 'table', run: table },
      { label: 'Quote', icon: 'quote', run: prefix('> ') },
      { label: 'Code', icon: 'code', run: code },
    ]
    return (
      <div className="rn-dock rn-dock--start" role="toolbar" aria-label="Get started with">
        <span className="rn-dock__label">Get started with</span>
        <div className="rn-dock__pills">
          {starts.map(({ label, icon, run, main }: { label: string; icon: string; run: () => void; main?: boolean }) => (
            <button key={label} type="button" className={`rn-dock__pill ${main ? 'is-main' : ''}`.trim()} onMouseDown={(e) => e.preventDefault()} onClick={run}>
              <Icon name={icon} size={15} />
              {label}
            </button>
          ))}
          <button type="button" className="rn-dock__pill rn-dock__pill--more" aria-label="More blocks" title="More blocks (/)" onMouseDown={(e) => e.preventDefault()} onClick={onMore}>
            <Icon name="plus" size={15} />
          </button>
        </div>
      </div>
    )
  }

  const styles = [
    [
      { name: 'Heading 1', hint: '#', face: 'H1', run: prefix('# ') },
      { name: 'Heading 2', hint: '##', face: 'H2', run: prefix('## ') },
      { name: 'Heading 3', hint: '###', face: 'H3', run: prefix('### ') },
    ],
    [
      { name: 'Bold', hint: '**text** ⌘B', face: <b>B</b>, run: wrap('**') },
      { name: 'Italic', hint: '*text* ⌘I', face: <i>I</i>, run: wrap('*') },
      { name: 'Strikethrough', hint: '~~text~~', face: <s>S</s>, run: wrap('~~') },
    ],
    [
      { name: 'List', hint: '-', face: <Icon name="list" size={15} />, run: prefix('- ') },
      { name: 'Task', hint: '- [ ]', face: <Icon name="tasks" size={15} />, run: prefix('- [ ] ') },
      { name: 'Quote', hint: '>', face: <Icon name="quote" size={15} />, run: prefix('> ') },
    ],
    [
      { name: 'Code block', hint: '```', face: <Icon name="code" size={15} />, run: code },
      { name: 'Table', hint: '| |', face: <Icon name="table" size={15} />, run: table },
      { name: 'Link note', hint: '[[', face: <Icon name="link" size={15} />, run: onLink },
    ],
  ]
  return (
    <div className="rn-dock rn-dock--styles" role="toolbar" aria-label="Text styles">
      {styles.map((group, i) => (
        <div key={i} className="rn-dock__group">
          {group.map(({ name, hint, face, run }) => (
            <button key={name} type="button" className="rn-dock__style" aria-label={name} title={`${name}  ${hint}`} onMouseDown={(e) => e.preventDefault()} onClick={run}>
              {face}
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}
