import { useEffect, useMemo, useState } from 'react'
import { Button } from '../../../components/primitives/Button'
import { addDays, dayLabel, monday } from '../../../domain/dates'
import * as vault from '../../../stores/vault'
import { bookProgress, daysFrom, readingStreak, sum } from '../logic'
import type { Book, BookQuote } from '../records'
import { DateInput } from '../roadmap/DateInput'
import { AddLine, Chart, Empty, IconAction, Links, Meter, NumberField, PlanShell, Section, Stat, type PlanViewProps } from '../shared'

const STATUS: Record<Book['status'], string> = { reading: 'Reading', want: 'Want to read', finished: 'Finished' }

function Cover({ book }: { book: Book }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let here = true
    setUrl(null)
    if (book.cover) vault.attachmentUrl(book.cover).then((u) => here && setUrl(u), () => {})
    return () => {
      here = false
    }
  }, [book.cover])
  return <span className="rn-cover">{url ? <img src={url} alt="" onError={() => setUrl(null)} /> : book.title}</span>
}

/** Fields that follow from a new status */
function statusFields(book: Book, status: Book['status'], today: string): Partial<Book> {
  return {
    status,
    startedAt: status === 'want' ? book.startedAt : (book.startedAt ?? today),
    finishedAt: status === 'finished' ? (book.finishedAt ?? today) : null,
    pagesCurrent: status === 'finished' ? (book.pagesTotal ?? book.pagesCurrent) : book.pagesCurrent,
  }
}

function BookPage({ book, ...props }: PlanViewProps & { book: Book }) {
  const { plan, today, notes, onOpenNote, onConfirm } = props
  const entries = vault.useVault((s) => s.records.reading_entries).filter((e) => e.bookId === book.id).sort((a, b) => b.date.localeCompare(a.date))
  const quotes = vault.useVault((s) => s.records.book_quotes).filter((q) => q.bookId === book.id).sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || a.createdAt.localeCompare(b.createdAt))
  const [log, setLog] = useState<{ date: string; pages: number | null; minutes: number | null }>({ date: today, pages: null, minutes: null })
  const [quote, setQuote] = useState<{ content: string; page: number | null }>({ content: '', page: null })
  const live = useMemo(() => notes.filter((n) => !n.trashed), [notes])
  const patch = (fields: Partial<Book>) => vault.patchRecord('books', book.id, fields)
  const progress = bookProgress(book)

  const addEntry = () => {
    if (!log.pages && !log.minutes) return
    vault.putRecord('reading_entries', { id: crypto.randomUUID(), bookId: book.id, date: log.date, pagesRead: log.pages ?? 0, duration: log.minutes })
    const pagesCurrent = Math.min(book.pagesTotal ?? Infinity, book.pagesCurrent + (log.pages ?? 0))
    patch({ ...(book.status === 'want' && statusFields(book, 'reading', log.date)), pagesCurrent })
    setLog({ ...log, pages: null, minutes: null })
  }

  /** The note about the book. It is made with the first thing that goes in. */
  const bookNote = (text = '') => {
    const known = live.find((n) => n.id === book.noteId)
    if (known) {
      if (text) vault.editNote(known.id, `${known.content.trimEnd()}\n\n${text}\n`)
      return known.id
    }
    const id = vault.createNote({ spaceId: plan.spaceId, title: book.title, content: `${book.author ? `*${book.author}*\n\n` : ''}${text && text + '\n'}` })
    patch({ noteId: id })
    return id
  }
  const copyQuote = (q: BookQuote) => {
    const text = `${q.content.split('\n').map((l) => '> ' + l).join('\n')}${q.page ? `\n> — p. ${q.page}` : ''}`
    vault.putRecord('book_quotes', { ...q, noteId: bookNote(text) })
  }

  return (
    <div className="rn-book-page">
      <div className="rn-form-grid">
        <Cover book={book} />
        <label className="rn-link-btn">
          {book.cover ? 'Change cover…' : 'Add a cover…'}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              const id = file && (await vault.storeFile(file))
              if (id) patch({ cover: id })
            }}
          />
        </label>
        {book.cover && (
          <button type="button" className="rn-link-btn" onClick={() => patch({ cover: null })}>
            Remove cover
          </button>
        )}
      </div>

      <div className="rn-form-grid">
        <div className="rn-plan-fields">
          <label className="rn-field">
            Title
            <input className="rn-input" value={book.title} onChange={(e) => patch({ title: e.target.value })} />
          </label>
          <label className="rn-field">
            Author
            <input className="rn-input" value={book.author} onChange={(e) => patch({ author: e.target.value })} />
          </label>
          <label className="rn-field">
            Status
            <select className="rn-select" value={book.status} onChange={(e) => patch(statusFields(book, e.target.value as Book['status'], today))}>
              {Object.entries(STATUS).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="rn-plan-fields">
          <label className="rn-field">
            On page
            <NumberField whole className="rn-input" value={book.pagesCurrent} onCommit={(n) => patch({ pagesCurrent: n ?? 0 })} />
          </label>
          <label className="rn-field">
            Pages
            <NumberField whole className="rn-input" value={book.pagesTotal} onCommit={(pagesTotal) => patch({ pagesTotal })} />
          </label>
          <label className="rn-field">
            Started
            <DateInput className="rn-input" value={book.startedAt} onCommit={(startedAt) => patch({ startedAt })} />
          </label>
          <label className="rn-field">
            Finished
            <DateInput className="rn-input" value={book.finishedAt} min={book.startedAt ?? undefined} onCommit={(finishedAt) => patch({ finishedAt })} />
          </label>
        </div>
        {progress !== null && (
          <div className="rn-plan-line">
            <Meter value={progress} label={`${progress}% read`} />
            <span className="rn-mono-note">{progress}%</span>
          </div>
        )}
        <div className="rn-plan-days" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" aria-pressed={(book.rating ?? 0) >= n} aria-label={`${n} of 5`} onClick={() => patch({ rating: book.rating === n ? null : n })}>
              ★
            </button>
          ))}
        </div>

        <Section title="Reading log">
          <form
            className="rn-plan-fields"
            onSubmit={(e) => {
              e.preventDefault()
              addEntry()
            }}
          >
            <label className="rn-field">
              Day
              <DateInput className="rn-input rn-input--sm" value={log.date} max={today} onCommit={(date) => date && setLog({ ...log, date })} />
            </label>
            <label className="rn-field">
              Pages read
              <NumberField whole value={log.pages} onCommit={(pages) => setLog((l) => ({ ...l, pages }))} />
            </label>
            <label className="rn-field">
              Minutes
              <NumberField whole value={log.minutes} onCommit={(minutes) => setLog((l) => ({ ...l, minutes }))} />
            </label>
            <div className="rn-field">
              &nbsp;
              <Button type="submit" size="sm" disabled={!log.pages && !log.minutes}>
                Add
              </Button>
            </div>
          </form>
          <div>
            {entries.map((e) => (
              <div key={e.id} className="rn-plan-line">
                <span className="rn-plan-grow">{dayLabel(e.date, today)}</span>
                <span className="rn-mono-note">
                  {[e.pagesRead > 0 && `${e.pagesRead} pages`, e.duration && `${e.duration} min`].filter(Boolean).join(' · ')}
                </span>
                <IconAction
                  icon="trash"
                  label="Delete entry"
                  onClick={() => {
                    patch({ pagesCurrent: Math.max(0, book.pagesCurrent - e.pagesRead) })
                    void vault.deleteRecords([{ table: 'reading_entries', id: e.id }])
                  }}
                />
              </div>
            ))}
            {!entries.length && <Empty>Add what you read each day. The page you are on moves along.</Empty>}
          </div>
        </Section>

        <Section title="Quotes">
          {quotes.map((q) => (
            <div key={q.id}>
              <blockquote className="rn-quote">{q.content}</blockquote>
              <div className="rn-plan-bar">
                <span className="rn-mono-note">{q.page ? `Page ${q.page}` : 'No page'}</span>
                {live.some((n) => n.id === q.noteId) ? (
                  <button type="button" className="rn-link-btn" onClick={() => onOpenNote(q.noteId!)}>
                    Open note
                  </button>
                ) : (
                  <button type="button" className="rn-link-btn" onClick={() => copyQuote(q)}>
                    Copy to the book’s note
                  </button>
                )}
                <IconAction icon="trash" label="Delete quote" onClick={() => void vault.deleteRecords([{ table: 'book_quotes', id: q.id }])} />
              </div>
            </div>
          ))}
          <textarea className="rn-plan-text" value={quote.content} onChange={(e) => setQuote({ ...quote, content: e.target.value })} placeholder="A passage worth keeping" aria-label="New quote" />
          <div className="rn-plan-bar">
            <NumberField whole value={quote.page} placeholder="Page" aria-label="Page of the quote" onCommit={(page) => setQuote((q) => ({ ...q, page }))} />
            <Button
              size="sm"
              disabled={!quote.content.trim()}
              onClick={() => {
                vault.putRecord('book_quotes', { id: crypto.randomUUID(), bookId: book.id, content: quote.content.trim(), page: quote.page, noteId: null, createdAt: new Date().toISOString() })
                setQuote({ content: '', page: null })
              }}
            >
              Add quote
            </Button>
          </div>
        </Section>

        <Section title="Note">
          <Links kind="note" ids={book.noteId ? [book.noteId] : []} items={live} onOpen={onOpenNote} onChange={(ids) => patch({ noteId: ids.at(-1) ?? null })}>
            {!live.some((n) => n.id === book.noteId) && (
              <button type="button" className="rn-link-btn" onClick={() => onOpenNote(bookNote())}>
                Create a note for this book
              </button>
            )}
          </Links>
        </Section>
        <div>
          <Button
            size="sm"
            variant="danger"
            onClick={() =>
              onConfirm({
                title: 'Delete this book?',
                detail: `“${book.title}”, its reading log and quotes are deleted. Its note stays. This cannot be undone.`,
                action: 'Delete book',
                onConfirm: () => void vault.deleteRecords([{ table: 'books', id: book.id }]),
              })
            }
          >
            Delete book
          </Button>
        </div>
      </div>
    </div>
  )
}

export function ReadingView(props: PlanViewProps) {
  const { plan, today, onBack, onAskAI } = props
  const all = vault.useVault((s) => s.records.books)
  const allEntries = vault.useVault((s) => s.records.reading_entries)
  const [open, setOpen] = useState<string | null>(null)
  const books = useMemo(() => all.filter((b) => b.planId === plan.id), [all, plan.id])
  const entries = useMemo(() => {
    const ids = new Set(books.map((b) => b.id))
    return allEntries.filter((e) => ids.has(e.bookId))
  }, [allEntries, books])
  const book = books.find((b) => b.id === open)
  const week = monday(today)
  const add = (title: string) => {
    const made: Book = {
      id: crypto.randomUUID(),
      planId: plan.id,
      title,
      author: '',
      cover: null,
      pagesTotal: null,
      pagesCurrent: 0,
      status: 'want',
      rating: null,
      startedAt: null,
      finishedAt: null,
      noteId: null,
      createdAt: new Date().toISOString(),
    }
    vault.putRecord('books', made)
    setOpen(made.id)
  }

  return (
    <PlanShell
      plan={plan}
      facts={`${books.length} ${books.length === 1 ? 'book' : 'books'}`}
      onBack={onBack}
      onAskAI={onAskAI}
      actions={
        book && (
          <Button size="sm" variant="outline" onClick={() => setOpen(null)}>
            All books
          </Button>
        )
      }
    >
      {book ? (
        <BookPage key={book.id} {...props} book={book} />
      ) : (
        <>
          <div className="rn-plan-stats">
            <Stat label="Pages this week" value={sum(entries.filter((e) => e.date >= week), (e) => e.pagesRead)} />
            <Stat label="Days in a row" value={readingStreak(entries, today)} />
            <Stat label={`Finished in ${today.slice(0, 4)}`} value={books.filter((b) => b.status === 'finished' && b.finishedAt?.startsWith(today.slice(0, 4))).length} />
          </div>
          <AddLine placeholder="Title of a book" label="Add book" onAdd={add} />
          {(Object.keys(STATUS) as Book['status'][]).map((status) => {
            const shelf = books.filter((b) => b.status === status).sort((a, b) => (b.finishedAt ?? b.createdAt).localeCompare(a.finishedAt ?? a.createdAt))
            return (
              shelf.length > 0 && (
                <Section key={status} title={STATUS[status]}>
                  <div className="rn-books">
                    {shelf.map((b) => (
                      <button key={b.id} type="button" className="rn-book" onClick={() => setOpen(b.id)}>
                        <Cover book={b} />
                        {b.title}
                        {b.author && <span>{b.author}</span>}
                        {status === 'reading' && <span>{bookProgress(b) === null ? `Page ${b.pagesCurrent}` : `${bookProgress(b)}% · page ${b.pagesCurrent}`}</span>}
                        {b.rating && <span aria-label={`${b.rating} of 5`}>{'★'.repeat(b.rating)}</span>}
                      </button>
                    ))}
                  </div>
                </Section>
              )
            )
          })}
          {!books.length && <Empty>Add the book you are reading, or one you want to read.</Empty>}
          {entries.length > 0 && (
            <Chart
              title="Pages per day"
              kind="bar"
              unit="pages"
              points={daysFrom(addDays(today, -29), 30).map((d) => ({ label: `${Number(d.slice(8))}.${Number(d.slice(5, 7))}`, value: sum(entries.filter((e) => e.date === d), (e) => e.pagesRead) }))}
            />
          )}
        </>
      )}
    </PlanShell>
  )
}
