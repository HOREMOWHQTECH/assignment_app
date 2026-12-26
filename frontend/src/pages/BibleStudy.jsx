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
import { ConferenceKpiGrid, componentKpiRows } from '../components/ConferenceKpi.jsx'
import { bookPercent, doneCount, isBookComplete } from '../lib/bible.js'

const TABS = [
  { key: 'assignment', label: '2027 Assignment' },
  { key: 'all', label: 'All Books' },
]

function BookRow({ book, chapters, scope, saving, onCycle, onToggleComplete }) {
  const [open, setOpen] = useState(false)
  const done = doneCount(chapters)
  const pct = bookPercent(book, chapters)
  const complete = isBookComplete(book, chapters)

  return (
    <div className={`bs-book${open ? ' open' : ''}${complete ? ' complete' : ''}`}>
      <div className="bs-book-row">
        <button
          className="bs-book-head"
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
        >
          <span className="bs-book-text">
            <span className="bs-book-name">{book.name}</span>
            <span className="bs-book-meta">
              {done}/{book.chapters} chapters · {pct}%
            </span>
          </span>
          <span className="bs-book-bar" aria-hidden="true">
            <i style={{ width: `${pct}%` }} />
          </span>
          <Icon name="chevD" className="i bs-chev" />
        </button>
        <button
          className={`bs-book-toggle${complete ? ' on' : ''}`}
          type="button"
          disabled={saving}
          aria-pressed={complete}
          aria-label={
            complete
              ? `Unmark ${book.name} (${scope})`
              : `Mark ${book.name} completed (${scope})`
          }
          onClick={() => onToggleComplete(book.name, !complete, scope)}
        >
          <Icon name="check" />
          {complete ? 'Unmark' : 'Mark complete'}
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
                    disabled={saving}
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
    saving,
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
  const reportRows = componentKpiRows(report?.conferences, 'bible', (entry) => entry.rangeLabel)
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
      <main>
        <ConferenceKpiGrid
          rows={kpiRows}
          unit="chapters"
          ariaLabel="Conference Bible reading targets"
          loading={reportLoading && !kpiRows.length}
        />
        {showCommentary && commentaryNote && scope === 'commentary' && (
          <p className="dash-note">{commentaryNote}</p>
        )}
        {audioNote && <p className="dash-note">{audioNote}</p>}

        <div className="bs-filters">
        {showCommentary && (
          <div className="bs-tabs" role="tablist" aria-label="Progress scope">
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
          <div className="bs-tabs" role="tablist" aria-label="Book list">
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
          <label className="bs-search">
            <Icon name="search" />
            <input
              type="search"
              placeholder="Search books…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search books"
            />
          </label>
        </div>

        <div className="bs-list">
          {filtered.map((book) => (
            <BookRow
              key={book.name}
              book={book}
              chapters={activeProgress[book.name] || {}}
              scope={scope}
              saving={saving}
              onCycle={cycleChapter}
              onToggleComplete={setBookComplete}
            />
          ))}
          {filtered.length === 0 && (
            <p className="dash-empty">
              {books.length ? 'No books match your search.' : 'Loading books…'}
            </p>
          )}
        </div>
      </main>
    </AppShell>
  )
}
