import { useState } from 'react'
import { BOOK_THEMES } from './Page.jsx'

const THEME_OPTIONS = [
  { id: 'paper', label: 'Paper', swatch: 'bg-paper border-ink/30' },
  { id: 'sepia', label: 'Sepia', swatch: 'bg-sepia border-ink/30' },
  { id: 'night', label: 'Night', swatch: 'bg-night border-white/30' },
]

/**
 * Controls
 * Accessible book reader toolbar, theme toggle (Paper / Sepia / Night),
 * clamped font-size controls (14–26px), chapter jump menu, thin bottom progress bar,
 * and live-region announcement ("Page X of Y").
 */
export default function Controls({
  currentPage = 1,
  totalPages = 1,
  spreadEndPage = null,
  currentLabel = null,
  spreadEndLabel = null,
  totalLabel = null,
  fontSize = 19,
  minFontSize = 14,
  maxFontSize = 26,
  theme = 'paper',
  dropCap = true,
  chapters = [],
  activeChapterId = '',
  canGoPrev = false,
  canGoNext = false,
  isBusy = false,
  statusText = '',
  onPrev,
  onNext,
  onFontSizeChange,
  onThemeChange,
  onToggleDropCap,
  onSelectChapter,
}) {
  const [tocOpen, setTocOpen] = useState(false)
  const t = BOOK_THEMES[theme] || BOOK_THEMES.paper

  const safeTotal = Math.max(1, totalPages)
  const safeCurrent = Math.min(safeTotal, Math.max(1, currentPage))
  const displayMaxPage = spreadEndPage && spreadEndPage > safeCurrent
    ? Math.min(safeTotal, spreadEndPage)
    : safeCurrent
  const progressPct = Math.min(100, Math.max(0, (displayMaxPage / safeTotal) * 100))

  const focusRing = t.isNight
    ? 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DDD7CA] focus-visible:ring-offset-2 focus-visible:ring-offset-night'
    : 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-paper'

  return (
    <div className="w-full max-w-6xl mx-auto mt-3 space-y-2.5">
      {/* Screen-reader live region announcing Page X of Y */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {isBusy && statusText ? statusText : `Page ${safeCurrent} of ${safeTotal}`}
      </div>

      {/* Main Controls Bar */}
      <div
        className={[
          'relative flex flex-col items-stretch gap-2.5 rounded-2xl border px-2.5 py-2.5 shadow-sm transition-colors motion-reduce:transition-none sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-3.5',
          t.controlSurface,
        ].join(' ')}
      >
        {/* Left: Prev / Page X of Y / Next */}
        <div className="flex w-full min-w-0 items-center justify-between gap-1 sm:w-auto sm:justify-start sm:gap-2">
          <button
            type="button"
            onClick={onPrev}
            disabled={!canGoPrev || isBusy}
            aria-label="Previous page"
            className={[
              'inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-opacity motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-35 sm:px-3',
              t.border,
              t.buttonHover,
              focusRing,
            ].join(' ')}
          >
            <span aria-hidden="true">&larr;</span>
            <span>Prev</span>
          </button>

          <span className="min-w-0 flex-1 px-1 text-center text-xs font-book font-medium tabular-nums whitespace-nowrap sm:flex-none sm:px-2">
            {currentLabel
              ? spreadEndLabel && spreadEndLabel !== currentLabel
                ? `Pages ${currentLabel}–${spreadEndLabel} of ${totalLabel || safeTotal}`
                : `Page ${currentLabel} of ${totalLabel || safeTotal}`
              : spreadEndPage && spreadEndPage > safeCurrent
                ? `Pages ${safeCurrent}–${displayMaxPage} of ${safeTotal}`
                : `Page ${safeCurrent} of ${safeTotal}`}
          </span>

          <button
            type="button"
            onClick={onNext}
            disabled={!canGoNext || isBusy}
            aria-label="Next page"
            className={[
              'inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-opacity motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-35 sm:px-3',
              t.border,
              t.buttonHover,
              focusRing,
            ].join(' ')}
          >
            <span>Next</span>
            <span aria-hidden="true">&rarr;</span>
          </button>

          {isBusy && (
            <span className="inline-flex basis-full items-center justify-center gap-1.5 pt-0.5 text-xs opacity-70 sm:basis-auto sm:justify-start sm:pt-0" role="status">
              <span className="h-2 w-2 rounded-full bg-current animate-pulse motion-reduce:animate-none" />
              <span>{statusText || 'Processing…'}</span>
            </span>
          )}
        </div>

        {/* Center/Right: Chapters, Font Size A-/A+, Drop Cap, Theme */}
        <div className="ml-0 flex w-full flex-wrap items-center justify-center gap-2 sm:ml-auto sm:w-auto sm:justify-end">
          {chapters.length > 1 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setTocOpen((o) => !o)}
                aria-expanded={tocOpen}
                aria-label="Select chapter"
                className={[
                  'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium',
                  t.border,
                  t.buttonHover,
                  focusRing,
                ].join(' ')}
              >
                <span>Chapters</span>
                <span aria-hidden="true" className="text-[10px] opacity-70">{tocOpen ? '▲' : '▼'}</span>
              </button>

              {tocOpen && (
                <div
                  role="menu"
                  aria-label="Chapters"
                  className={[
                    'absolute right-0 bottom-full mb-2 w-64 p-1.5 rounded-xl border shadow-xl z-30',
                    t.controlSurface,
                  ].join(' ')}
                >
                  {chapters.map((ch) => {
                    const active = ch.id === activeChapterId
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setTocOpen(false)
                          onSelectChapter?.(ch)
                        }}
                        className={[
                          'w-full text-left px-3 py-2 rounded-lg text-xs font-book flex items-baseline justify-between gap-2',
                          active ? t.activePill : t.buttonHover,
                          focusRing,
                        ].join(' ')}
                      >
                        <span className="truncate">
                          <span className="opacity-65 mr-1.5">{ch.number}.</span>
                          {ch.title}
                        </span>
                        {ch.startPageIndex !== undefined && (
                          <span className="text-[11px] opacity-65 tabular-nums shrink-0">
                            p.{ch.startPageIndex + 1}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* Font size A- / A+ */}
          <div
            className={`inline-flex items-center rounded-xl border overflow-hidden ${t.border}`}
            role="group"
            aria-label="Font size"
          >
            <button
              type="button"
              onClick={() => onFontSizeChange?.(Math.max(minFontSize, fontSize - 1))}
              disabled={fontSize <= minFontSize}
              aria-label="Decrease font size"
              className={`px-2.5 py-1.5 text-xs font-semibold disabled:opacity-35 ${t.buttonHover} ${focusRing}`}
            >
              A-
            </button>
            <span className={`px-2 py-1.5 text-[11px] tabular-nums border-x ${t.border} opacity-75`}>
              {fontSize}px
            </span>
            <button
              type="button"
              onClick={() => onFontSizeChange?.(Math.min(maxFontSize, fontSize + 1))}
              disabled={fontSize >= maxFontSize}
              aria-label="Increase font size"
              className={`px-2.5 py-1.5 text-xs font-semibold disabled:opacity-35 ${t.buttonHover} ${focusRing}`}
            >
              A+
            </button>
          </div>

          {onToggleDropCap && (
            <button
              type="button"
              onClick={onToggleDropCap}
              aria-pressed={dropCap}
              aria-label="Toggle chapter drop caps"
              title="Toggle drop caps"
              className={[
                'px-2.5 py-1.5 rounded-xl border text-xs font-book font-bold',
                dropCap ? t.activePill : `${t.border} ${t.buttonHover}`,
                focusRing,
              ].join(' ')}
            >
              Drop Cap
            </button>
          )}

          {/* Theme Switcher */}
          <div
            className={`inline-flex items-center gap-1 p-1 rounded-xl border ${t.border}`}
            role="group"
            aria-label="Reading theme"
          >
            {THEME_OPTIONS.map((opt) => {
              const active = theme === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onThemeChange?.(opt.id)}
                  aria-pressed={active}
                  aria-label={`${opt.label} theme`}
                  className={[
                    'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors motion-reduce:transition-none',
                    active ? t.activePill : t.buttonHover,
                    focusRing,
                  ].join(' ')}
                >
                  <span className={`w-2.5 h-2.5 rounded-full border ${opt.swatch}`} aria-hidden="true" />
                  <span className="hidden sm:inline">{opt.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Thin Bottom Reading Progress Bar */}
      <div
        role="progressbar"
        aria-label="Book reading progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progressPct)}
        className={`h-1 w-full rounded-full overflow-hidden ${t.progressTrack}`}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${t.progressFill}`}
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  )
}
