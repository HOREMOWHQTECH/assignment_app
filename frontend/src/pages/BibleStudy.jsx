import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import {
  useBibleAssignment,
  useBibleBooks,
  useBibleProgress,
} from '../api/bibleStudy.js'
import { useReportSummary } from '../api/reports.js'
import { ConferenceKpiCard, componentKpiRows } from '../components/ConferenceKpi.jsx'
import { bookPercent, doneCount, isBookComplete } from '../lib/bible.js'

const TABS = [
  { key: 'assignment', label: '2027 Assignment' },
  { key: 'all', label: 'All Books' },
]

function BookRow({ book, chapters, scope, onCycle, onToggleComplete }) {
  const [open, setOpen] = useState(false)
  const done = doneCount(chapters)
  const pct = bookPercent(book, chapters)
  const complete = isBookComplete(book, chapters)

  return (
    <div className={`tracker-book${open ? ' open' : ''}${complete ? ' complete' : ''}`}>
      <div className="tracker-book-row">
        <button
          className="tracker-book-head"
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={`${book.name}, ${done} of ${book.chapters} chapters, ${pct}%`}
        >
          <span className="tracker-book-text">
            <span className="tracker-book-name">
              {book.name}
              <Icon name="chevD" className="i tracker-chev" />
            </span>
            <span className="tracker-book-meta">
              {done}/{book.chapters} chapters
            </span>
          </span>
        </button>
        <button
          className={`ui-check${complete ? ' on' : ''}`}
          type="button"
          aria-pressed={complete}
          aria-label={
            complete
              ? `Unmark ${book.name} (${scope})`
              : `Mark ${book.name} completed (${scope})`
          }
          title={complete ? 'Unmark book' : 'Mark book complete'}
          onClick={() => onToggleComplete(book.name, !complete, scope)}
        >
          <Icon name="check" />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeInOut' }}
            style={{ overflow: 'hidden' }}
          >
            <div className="bs-chapters">
              {Array.from({ length: book.chapters }, (_, i) => i + 1).map((ch) => {
                const status = chapters[ch]
                return (
                  <button
                    key={ch}
                    className={`bs-ch${status ? ` ${status}` : ''}`}
                    type="button"
                              onClick={() => onCycle(book.name, ch, scope)}
                    title={`Chapter ${ch} — tap to cycle: not started → done → in progress`}
                    aria-label={`${book.name} chapter ${ch}${status ? `, ${status}` : ''}`}
                  >
                    {status === 'done' ? <Icon name="check" /> : ch}
                  </button>
                )
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export default function BibleStudy() {
  const {
    progress,
    commentaryProgress,
    assignment: progressAssignment,
    cycleChapter,
    setBookComplete,
  } = useBibleProgress()
  const books = useBibleBooks()
  const { assignment: booksAssignment } = useBibleAssignment()
  const assignment = progressAssignment || booksAssignment
  const [tab, setTab] = useState('assignment')
  const [scope, setScope] = useState('bible')
  const [query, setQuery] = useState('')

  const assignmentNames = useMemo(
    () => new Set((assignment?.books || []).map((book) => book.name)),
    [assignment],
  )
  const assignmentBooks = useMemo(
    () => books.filter((book) => assignmentNames.has(book.name)),
    [books, assignmentNames],
  )
  const activeProgress = scope === 'commentary' ? commentaryProgress : progress

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = tab === 'assignment' ? assignmentBooks : books
    return q ? list.filter((b) => b.name.toLowerCase().includes(q)) : list
  }, [tab, query, books, assignmentBooks])

  // Per-conference Bible KPI (Admin 2027 milestones, backend
  // gender-filtered: a man never receives Women). Report rows first;
  // assignment milestones from the Bible API as the live fallback.
  const { data: report, isLoading: reportLoading } = useReportSummary()
  const reportRows = componentKpiRows(
    report?.conferences,
    scope === 'commentary' ? 'commentary' : 'bible',
    (entry) => entry.rangeLabel,
  )
  const kpiRows = reportRows.length
    ? reportRows
    : (assignment?.milestones || []).map((m) => ({
        key: m.key,
        label: m.label,
        logged: scope === 'commentary' && m.commentary ? m.commentary.logged : m.logged,
        target: m.target,
        remaining: scope === 'commentary' && m.commentary ? m.commentary.remaining : m.remaining,
        percent: scope === 'commentary' && m.commentary ? m.commentary.percent : m.percent,
        detail: m.rangeLabel,
      }))
  const audioNote = report?.assignment2027?.audio?.note || assignment?.audio?.note
  const commentaryNote = assignment?.commentaryNote
  const showCommentary = Boolean(assignment?.commentaryForLeaders)

  return (
    <AppShell title="Bible Study Tracker">
      <main className="ui-page tracker-main">
        <ConferenceKpiCard
          rows={kpiRows}
          unit=""
          ariaLabel="Conference Bible reading targets"
          loading={reportLoading && !kpiRows.length}
        />
        {showCommentary && commentaryNote && scope === 'commentary' && (
          <p className="ui-note-line">{commentaryNote}</p>
        )}
        {audioNote && <p className="ui-note-line">{audioNote}</p>}

        <div className="bs-filters">
        {showCommentary && (
          <div className="ui-segmented tracker-scope" role="tablist" aria-label="Progress scope">
            {[
              { key: 'bible', label: 'Bible' },
              { key: 'commentary', label: 'Commentary' },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={scope === t.key}
                className={scope === t.key ? 'on' : ''}
                onClick={() => setScope(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
          <div className="ui-segmented tracker-tabs" role="tablist" aria-label="Book list">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                className={tab === t.key ? 'on' : ''}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <label className="ui-search tracker-search">
            <Icon name="search" />
            <input
              type="search"
              placeholder="Search books"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search books"
            />
          </label>
        </div>

        <section className="ui-card tracker-card" aria-label="Bible books">
          {filtered.map((book) => (
            <BookRow
              key={book.name}
              book={book}
              chapters={activeProgress[book.name] || {}}
              scope={scope}
              onCycle={cycleChapter}
              onToggleComplete={setBookComplete}
            />
          ))}
          {filtered.length === 0 && (
            <p className="ui-note">
              {books.length ? 'No books match your search.' : 'Loading books…'}
            </p>
          )}
        </section>
      </main>
    </AppShell>
  )
}
