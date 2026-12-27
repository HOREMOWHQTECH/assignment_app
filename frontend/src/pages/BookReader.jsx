import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { motion, useReducedMotion } from 'framer-motion'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import { useTheme } from '../theme/ThemeContext.jsx'
import PdfImageReader from '../components/PdfImageReader.jsx'
import BookBlocks from '../components/BookBlocks.jsx'
import SpeechBar from '../components/SpeechBar.jsx'
import { BOOK_THEMES } from '../components/Page.jsx'
import { usePagination, PAGE_CLASSES, PAGE_PAD } from '../hooks/usePagination.js'
import { useSpeechReader } from '../hooks/useSpeechReader.js'
import { blocksToSpeechText, normalizeServerPageToChapter } from '../data/bookData.js'
import { useBooksQuery, useBookProgress, useHighlights, useBookContent } from '../api/books.js'
import { api, errorMessage } from '../api/client.js'
import { useAuth } from '../auth/AuthContext.jsx'
import '../styles/bookReader.css'

const THEME_STORAGE_KEY = 'horemow-reader-theme'
const FONT_STORAGE_KEY = 'horemow-reader-font-size'
const DROPCAP_STORAGE_KEY = 'horemow-reader-dropcap'
const POS_STORAGE_PREFIX = 'horemow-reader-pos:'
const LOCAL_HIGHLIGHTS_PREFIX = 'horemow-reader-hl:'

const MIN_FONT_SIZE = 14
const MAX_FONT_SIZE = 26
const FLIP_MS = 640

const BATCH_WINDOW_SIZE = 6
const REMOTE_STALE_TIME_MS = 30 * 60_000
const REMOTE_GC_TIME_MS = 60 * 60_000

const THEME_OPTIONS = [
  { id: 'paper', label: 'Paper', swatch: 'bg-paper border-ink/30' },
  { id: 'sepia', label: 'Sepia', swatch: 'bg-sepia border-ink/30' },
  { id: 'night', label: 'Night', swatch: 'bg-night border-white/30' },
]


// Back goes to where the reader actually came from (previous history
// entry), not a fresh /books push. A fresh push left the previous page
// mounted under a retained scroll/body-lock and showed blank until a
// manual reload. Deep links (no in-app history) fall back to backTo.
function ReaderBack({ to, className, label, children }) {
  const navigate = useNavigate()
  const goBack = () => {
    document.body.style.overflow = ''
    if (window.history.state && window.history.state.idx > 0) navigate(-1)
    else navigate(to)
  }
  return (
    <button type="button" className={className} aria-label={label} onClick={goBack}>
      {children}
    </button>
  )
}

function clampFontSize(val) {
  const num = Number(val)
  if (!Number.isFinite(num)) return 19
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(num)))
}

function readStoredTheme() {
  if (typeof window === 'undefined') return 'paper'
  const val = window.localStorage.getItem(THEME_STORAGE_KEY)
  return val === 'paper' || val === 'sepia' || val === 'night' ? val : 'paper'
}

function readStoredFontSize() {
  if (typeof window === 'undefined') return 19
  const raw = window.localStorage.getItem(FONT_STORAGE_KEY)
  if (raw !== null) return clampFontSize(raw)
  return window.innerWidth >= 768 ? 19 : 17
}

function readStoredDropCap() {
  if (typeof window === 'undefined') return true
  const raw = window.localStorage.getItem(DROPCAP_STORAGE_KEY)
  return raw === null ? true : raw === 'true'
}

function readSavedPosition(bookId) {
  if (typeof window === 'undefined' || !bookId) return null
  try {
    const raw = window.localStorage.getItem(`${POS_STORAGE_PREFIX}${bookId}`)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeSavedPosition(bookId, pos) {
  if (typeof window === 'undefined' || !bookId) return
  try {
    window.localStorage.setItem(`${POS_STORAGE_PREFIX}${bookId}`, JSON.stringify(pos))
  } catch {
    // Ignore storage quota errors
  }
}

function readLocalHighlights(bookId) {
  try {
    const raw = window.localStorage.getItem(`${LOCAL_HIGHLIGHTS_PREFIX}${bookId}`)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * Extracts the running-head candidate from a page's raw text: the first
 * non-empty line, collapsing the doubled "Title Title" form that appears
 * when two facing pages' headers merge during extraction.
 */
function runningHeadCandidate(text) {
  const line = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean) || ''
  // The cap must allow the doubled "Title Title" running-head form (~2× a
  // normal title length) or those pages would be skipped entirely.
  if (line.length < 4 || line.length > 200) return ''
  const lower = line.toLowerCase()
  const mid = Math.floor(line.length / 2)
  for (let i = Math.max(2, mid - 3); i <= Math.min(line.length - 2, mid + 3); i += 1) {
    const a = line.slice(0, i).trim().toLowerCase()
    const b = line.slice(i).trim().toLowerCase()
    if (a.length >= 4 && a === b) return line.slice(0, i).trim()
  }
  return line
}

/**
 * One side of the flipping leaf. Structured (chapter) books render the
 * measured pagination blocks inside the same shell geometry the measuring
 * container uses; remote PDF books render the extracted page text like the
 * Bible commentary reader does.
 */
function PageFace({
  page = null,
  remoteBlocks = null,
  isRemote = false,
  frontMatter = false,
  folio = null,
  fontSize = 19,
  lang = 'en',
  measureWidth = 0,
  measureHeight = 0,
  themeConfig,
  quotes = [],
  onRemoveHighlight,
  dimmed = false,
}) {
  const t = themeConfig

  if (isRemote) {
    return (
      <div className="flex h-full flex-col">
        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          style={{ '--page-h': `${measureHeight || 620}px` }}
        >
          <div className="mx-auto w-full max-w-[720px] px-5 pb-14 pt-7">
            <div className={PAGE_CLASSES.flow} style={{ fontSize: `${fontSize}px`, '--font-size': `${fontSize}px` }}>
              {remoteBlocks ? (
                // Front-matter pages (title/copyright/dedication) are faded so
                // they read as book furniture, not body content.
                <div className={frontMatter ? 'opacity-60' : undefined}>
                  <BookBlocks
                    blocks={remoteBlocks}
                    quoteBorder={t?.quoteBorder || 'border-ink/30'}
                    quotes={quotes}
                    onRemoveHighlight={onRemoveHighlight}
                  />
                </div>
              ) : (
                <div className="space-y-3 py-6" aria-busy="true" aria-label="Opening page">
                  <div className="sk sk-title w-1/2" />
                  <div className="sk sk-line w-[96%]" />
                  <div className="sk sk-line w-full" />
                  <div className="sk sk-line w-[92%]" />
                  <div className="sk sk-line w-[70%]" />
                  <p className="sub pt-2">Opening page…</p>
                </div>
              )}
            </div>
          </div>
        </div>
        {folio != null && (
          <footer className="page-folio shrink-0 select-none pb-2 pt-0.5 text-center text-[9px] font-bold tracking-[0.2em] tabular-nums text-[#9ca3af]">
            {folio}
          </footer>
        )}
      </div>
    )
  }

  // Front-matter pages (title/copyright) are faded so the book's own title
  // doesn't read as body content.
  const isFrontMatter = Boolean(
    page?.blocks?.some((b) => b.type === 'title-page' || b.type === 'imprint'),
  )

  return (
    <div className="flex h-full w-full justify-center">
      <article
        lang={lang}
        className={`${PAGE_CLASSES.shell} ${PAGE_PAD.measure} h-full`}
        style={{
          width: `${measureWidth}px`,
          height: '100%',
          fontSize: `${fontSize}px`,
          '--page-h': `${measureHeight}px`,
        }}
      >
        {/* Invisible running-head spacer: keeps measured geometry identical */}
        <header className={`${PAGE_CLASSES.header} invisible`} aria-hidden="true">
          <span />
          <span />
        </header>

        <div className={PAGE_CLASSES.viewport}>
          <div
            className={`${PAGE_CLASSES.flow} transition-opacity duration-200 motion-reduce:transition-none ${
              dimmed ? 'opacity-55' : 'opacity-100'
            }`}
            style={{ fontSize: `${fontSize}px`, '--font-size': `${fontSize}px` }}
          >
            {page ? (
              <div className={isFrontMatter ? 'opacity-60' : undefined}>
                <BookBlocks
                  blocks={page.blocks}
                  quoteBorder={t?.quoteBorder || 'border-ink/30'}
                  quotes={quotes}
                  onRemoveHighlight={onRemoveHighlight}
                />
              </div>
            ) : (
              <div className="space-y-3 pt-2" aria-busy="true" aria-label="Typesetting page">
                <div className="h-3.5 w-[92%] animate-pulse rounded bg-ink/10" />
                <div className="h-3.5 w-full animate-pulse rounded bg-ink/10" />
                <div className="h-3.5 w-[95%] animate-pulse rounded bg-ink/10" />
                <div className="h-3.5 w-[70%] animate-pulse rounded bg-ink/10" />
              </div>
            )}
          </div>
        </div>

        <footer className={PAGE_CLASSES.footer}>
          {page && !page.isBlankLeaf && !page.unnumbered ? page.printedLabel || '' : ''}
        </footer>
      </article>
    </div>
  )
}

/**
 * Core book reading surface, styled like the Bible commentary reader
 * (PdfTextReader): a rounded card with a sticky Prev / Page X of N / Next bar,
 * a reading column, a controls strip (chapters, font size, theme, drop cap),
 * and a sticky Previous / Next bar — with a real 3D page-flip on every turn.
 *
 * Two content modes:
 * 1) Structured chapter books (cleaned server content) — client-side DOM-measured
 *    pagination via usePagination sized to the reading column.
 * 2) Backend PDF books (`/books/:id/pages`) — server-extracted page text,
 *    same windowed TanStack Query pipeline the commentaries use.
 */
export function PhysicalBookReader({
  book = { id: '', title: 'Book', author: '', chapters: [] },
  endpoint = null,
  initialRemotePage = 1,
  onRemotePageChange,
  initialContentBlock = null,
  onContentBlockChange = null,
  headerActions = null,
  backTo = null,
  backLabel = 'Library',
  focusMode = false,
  onToggleFocusMode = null,
  isLoading = false,
}) {
  const queryClient = useQueryClient()
  const isRemoteMode = Boolean(endpoint)
  const bookId = book?.id || ''
  const bookTitle = book?.title || 'Book'
  const lang = book?.lang || 'en'

  // Reader preferences persisted in localStorage
  const [theme, setTheme] = useState(readStoredTheme)
  const [fontSize, setFontSize] = useState(readStoredFontSize)
  const [dropCap, setDropCap] = useState(readStoredDropCap)
  const t = BOOK_THEMES[theme] || BOOK_THEMES.paper
  const prefersReducedMotion = useReducedMotion()

  useEffect(() => {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  }, [theme])

  useEffect(() => {
    window.localStorage.setItem(FONT_STORAGE_KEY, String(fontSize))
  }, [fontSize])

  useEffect(() => {
    window.localStorage.setItem(DROPCAP_STORAGE_KEY, String(dropCap))
  }, [dropCap])

  const savedInitialPos = useMemo(() => readSavedPosition(bookId), [bookId])

  // Reading-area measurement: the flip viewport is the flex-1 region between
  // the bars; the probe mirrors the reading column's max width.
  const articleRef = useRef(null)
  const probeRef = useRef(null)
  const [area, setArea] = useState({ width: 0, height: 0 })

  useEffect(() => {
    const art = articleRef.current
    const probe = probeRef.current
    if (!art || !probe || typeof ResizeObserver === 'undefined') return undefined

    let timer = null
    const measure = () => {
      const w = Math.floor(probe.clientWidth)
      const h = Math.floor(art.clientHeight)
      if (!w || !h) return
      setArea((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }))
    }

    measure()
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = setTimeout(measure, 120)
    })
    observer.observe(art)
    observer.observe(probe)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [])

  // ---------------------------------------------------------------------------
  // Structured books: measured pagination
  // ---------------------------------------------------------------------------
  const structuredContent = useMemo(
    () => (isRemoteMode ? [] : book?.chapters || []),
    [book?.chapters, isRemoteMode],
  )

  const { pages, chaptersMeta, isPaginating, findPageIndexByOffset } = usePagination(
    structuredContent,
    isRemoteMode ? 0 : area.width,
    isRemoteMode ? 0 : area.height,
    fontSize,
    { dropCap, lang },
  )

  const charOffsetRef = useRef(savedInitialPos?.charOffset ?? 0)
  const [shownIdx, setShownIdx] = useState(() => savedInitialPos?.pageIndex ?? 0)
  const [flip, setFlip] = useState(null) // { dir, from, to } — keys: page index or PDF page no.

  const commitSamplePage = useCallback(
    (idx) => {
      const page = pages[idx]
      if (!page) return
      charOffsetRef.current = page.startOffset
      setShownIdx(idx)
      writeSavedPosition(bookId, {
        charOffset: page.startOffset,
        pageIndex: idx,
        chapterId: page.chapterId,
        updatedAt: Date.now(),
      })
    },
    [bookId, pages],
  )

  // Cleaned-content anchor: jump to the page holding a specific block
  // (derived from the saved PDF page) once pagination first completes.
  const anchorPendingRef = useRef(Boolean(initialContentBlock))
  const anchorTargetRef = useRef(initialContentBlock)
  const onContentBlockChangeRef = useRef(onContentBlockChange)
  onContentBlockChangeRef.current = onContentBlockChange

  useEffect(() => {
    if (isRemoteMode || isPaginating || pages.length === 0 || !anchorPendingRef.current) return
    const target = anchorTargetRef.current
    if (!target) { anchorPendingRef.current = false; return }
    const pageIdx = pages.findIndex(
      (p) => p.chapterId === target.chapterId && p.blocks.some((b) => (b.blockIndex ?? -1) >= target.blockIndex),
    )
    if (pageIdx < 0) { anchorPendingRef.current = false; return }
    const block = pages[pageIdx].blocks.find((b) => (b.blockIndex ?? -1) >= target.blockIndex) || pages[pageIdx].blocks[0]
    if (block) charOffsetRef.current = block.globalStart
    setShownIdx(pageIdx)
    anchorPendingRef.current = false
  }, [isPaginating, isRemoteMode, pages])

  // Keep the reading position stable across re-pagination (resize / font size)
  useEffect(() => {
    if (isRemoteMode || isPaginating || pages.length === 0 || anchorPendingRef.current) return
    const idx = findPageIndexByOffset(charOffsetRef.current)
    setShownIdx((prev) => {
      if (prev === idx) return prev
      const page = pages[idx]
      if (page) charOffsetRef.current = page.startOffset
      return idx
    })
  }, [bookId, findPageIndexByOffset, isPaginating, isRemoteMode, pages])

  // Persist structured reading position
  useEffect(() => {
    if (isRemoteMode || isPaginating || pages.length === 0) return
    const page = pages[shownIdx]
    if (!page) return
    charOffsetRef.current = page.startOffset
    writeSavedPosition(bookId, {
      charOffset: page.startOffset,
      pageIndex: shownIdx,
      chapterId: page.chapterId,
      updatedAt: Date.now(),
    })
    const firstBlock = page.blocks?.[0]
    if (firstBlock && onContentBlockChangeRef.current) {
      onContentBlockChangeRef.current({
        chapterId: page.chapterId,
        blockIndex: firstBlock.blockIndex ?? 0,
        srcPage: firstBlock.sourcePages?.[0] ?? null,
      })
    }
  }, [bookId, isPaginating, isRemoteMode, pages, shownIdx])

  // ---------------------------------------------------------------------------
  // Remote books: server page windows (same pipeline as Bible commentaries)
  // ---------------------------------------------------------------------------
  const [remotePage, setRemotePage] = useState(() => {
    const p = Math.max(1, Number(savedInitialPos?.remotePage || initialRemotePage) || 1)
    return p
  })
  const [shownPage, setShownPage] = useState(null)

  const fetchServerPageWindow = useCallback(
    async (pageNum, signal) => {
      const data = await api(`${endpoint}?page=${pageNum}&count=${BATCH_WINDOW_SIZE}`, { signal })
      const totalPages = Math.max(1, Number(data.totalPages) || 1)
      const title = data.title || bookTitle
      const primaryPage = Math.max(1, Number(data.page) || pageNum)
      const primaryEntry = {
        page: primaryPage,
        totalPages,
        text: data.text || '',
        title,
      }

      if (Array.isArray(data.pages) && data.pages.length > 0) {
        for (const item of data.pages) {
          const pNum = Math.max(1, Number(item.page) || 1)
          queryClient.setQueryData(['book-reader-page', endpoint, pNum], {
            page: pNum,
            totalPages,
            text: item.text || '',
            title,
          })
        }
      } else {
        queryClient.setQueryData(['book-reader-page', endpoint, primaryPage], primaryEntry)
      }

      return queryClient.getQueryData(['book-reader-page', endpoint, primaryPage]) || primaryEntry
    },
    [bookTitle, endpoint, queryClient],
  )

  const remoteQuery = useQuery({
    queryKey: ['book-reader-page', endpoint, remotePage],
    queryFn: ({ signal }) => fetchServerPageWindow(remotePage, signal),
    enabled: isRemoteMode,
    staleTime: REMOTE_STALE_TIME_MS,
    gcTime: REMOTE_GC_TIME_MS,
  })

  const remoteData = remoteQuery.data || null
  const remoteTotalPages = Math.max(0, remoteData?.totalPages || 0)
  const isPullingRemote = isRemoteMode && remoteQuery.isFetching && !remoteData

  // Chapter headings detected server-side from the extracted PDF pages.
  const remoteChaptersQuery = useQuery({
    queryKey: ['book-reader-chapters', bookId],
    queryFn: () => api(`/books/${bookId}/chapters`),
    enabled: isRemoteMode && Boolean(bookId),
    staleTime: 60_000,
  })
  const remoteChapters = useMemo(() => {
    const list = remoteChaptersQuery.data?.chapters || []
    const items = list.map((c) => ({ key: `p${c.page}`, title: c.title, page: c.page }))
    if (items.length && items[0].page > 1) items.unshift({ key: 'p1', title: 'Start', page: 1 })
    return items
  }, [remoteChaptersQuery.data])

  // Running heads: the book title repeated at the top of every PDF page.
  // Detected from the first line of every page currently in the query cache;
  // a line that opens >=40% of loaded pages (min 3) is treated as a running
  // head and stripped during block normalization. Recomputed as new page
  // windows are fetched (remotePage/shownPage are intentional deps).
  const runningHeads = useMemo(() => {
    if (!isRemoteMode || !remoteTotalPages) return []
    const counts = new Map()
    let loaded = 0
    const maxScan = Math.min(remoteTotalPages, 80)
    for (let p = 1; p <= maxScan; p += 1) {
      const entry = queryClient.getQueryData(['book-reader-page', endpoint, p])
      const text = entry?.text
      if (!text) continue
      loaded += 1
      const candidate = runningHeadCandidate(text).toLowerCase()
      if (candidate) counts.set(candidate, (counts.get(candidate) || 0) + 1)
    }
    if (loaded < 3) return []
    const threshold = Math.max(3, Math.ceil(loaded * 0.4))
    return [...counts.entries()]
      .filter(([, c]) => c >= threshold)
      .map(([h]) => h)
  }, [endpoint, isRemoteMode, queryClient, remotePage, remoteTotalPages, shownPage])

  // Warm the next page window so turns stay local
  useEffect(() => {
    if (!isRemoteMode || !remotePage) return
    for (const p of [remotePage + 1, remotePage - 1]) {
      if (p < 1) continue
      void queryClient.prefetchQuery({
        queryKey: ['book-reader-page', endpoint, p],
        queryFn: ({ signal }) => fetchServerPageWindow(p, signal),
        staleTime: REMOTE_STALE_TIME_MS,
        gcTime: REMOTE_GC_TIME_MS,
      })
    }
  }, [endpoint, fetchServerPageWindow, isRemoteMode, queryClient, remotePage])

  // When freshly pulled page data arrives, flip to it (or adopt it silently
  // for the very first page / reduced-motion users).
  useEffect(() => {
    if (!isRemoteMode || !remoteData || flip) return
    const p = remoteData.page
    if (shownPage == null) {
      setShownPage(p)
      return
    }
    if (p !== shownPage) {
      const entryReady = Boolean(queryClient.getQueryData(['book-reader-page', endpoint, p])?.text)
      if (prefersReducedMotion || !entryReady) {
        // Never flip to a page whose text has not arrived — that was
        // the blank screen on Prev/Next. Adopt it directly; the
        // previous page stays visible until this data lands.
        setShownPage(p)
      } else {
        setFlip({ dir: p > shownPage ? 1 : -1, from: shownPage, to: p })
      }
    }
  }, [endpoint, flip, isRemoteMode, prefersReducedMotion, queryClient, remoteData, shownPage])

  // Persist remote position + notify progress once a page is actually shown
  const onRemotePageChangeRef = useRef(onRemotePageChange)
  onRemotePageChangeRef.current = onRemotePageChange
  useEffect(() => {
    if (!isRemoteMode || shownPage == null) return
    writeSavedPosition(bookId, { remotePage: shownPage, updatedAt: Date.now() })
    onRemotePageChangeRef.current?.(shownPage, remoteTotalPages)
  }, [bookId, isRemoteMode, remoteTotalPages, shownPage])

  // ---------------------------------------------------------------------------
  // Highlights: API-backed for PDF books, device-local for cleaned-text mode
  // ---------------------------------------------------------------------------
  const highlightsApi = useHighlights(isRemoteMode ? bookId : null)
  const [localHighlights, setLocalHighlights] = useState(() => readLocalHighlights(bookId))
  const [hlPop, setHlPop] = useState(null) // { x, y, quote }
  // Highlight mode: when on, any text selection is saved instantly (no pill).
  // Persisted so it survives reloads; highlights themselves live server-side
  // for library books, so they follow the user across devices.
  const [highlightMode, setHighlightMode] = useState(
    () => typeof window !== 'undefined' && window.localStorage.getItem('hl-mode') === '1',
  )
  const toggleHighlightMode = useCallback(() => {
    setHighlightMode((m) => {
      const next = !m
      try {
        window.localStorage.setItem('hl-mode', next ? '1' : '0')
      } catch {}
      return next
    })
  }, [])
  const touchStartRef = useRef(null)

  const allHighlights = isRemoteMode ? highlightsApi.highlights : localHighlights

  const currentPageNum = isRemoteMode
    ? shownPage ?? remotePage
    : pages[Math.min(shownIdx, pages.length - 1)]?.pageNumber || 0

  const persistLocalHighlights = useCallback(
    (next) => {
      setLocalHighlights(next)
      try {
        window.localStorage.setItem(`${LOCAL_HIGHLIGHTS_PREFIX}${bookId}`, JSON.stringify(next))
      } catch {
        // Ignore storage quota errors
      }
    },
    [bookId],
  )

  const saveHighlight = useCallback(
    async (quote) => {
      const q = String(quote || '').trim()
      if (q.length <= 3 || currentPageNum <= 0) return
      // Don't store the same quote twice on the same page.
      if (allHighlights.some((h) => Number(h.page) === Number(currentPageNum) && h.quote === q)) return
      if (isRemoteMode) {
        try {
          await highlightsApi.add({ chapter: 0, page: currentPageNum, quote: q })
        } catch {
          // Highlight save is best-effort
        }
        return
      }
      const page = pages.find((p) => p.pageNumber === currentPageNum)
      persistLocalHighlights([
        ...localHighlights,
        { chapter: page?.chapterNumber || 0, page: currentPageNum, quote: q },
      ])
    },
    [allHighlights, currentPageNum, highlightsApi, isRemoteMode, localHighlights, pages, persistLocalHighlights],
  )

  const removeHighlight = useCallback(
    (index) => {
      if (isRemoteMode) {
        void highlightsApi.remove(index)
        return
      }
      persistLocalHighlights(localHighlights.filter((_, i) => i !== index))
    },
    [highlightsApi, isRemoteMode, localHighlights, persistLocalHighlights],
  )

  // ---------------------------------------------------------------------------
  // Unified turn / display state
  // ---------------------------------------------------------------------------
  const flipRef = useRef(null)
  useEffect(() => {
    flipRef.current = flip
  }, [flip])

  const currentKey = isRemoteMode ? shownPage : shownIdx
  const isInitialLoading = isLoading || (isRemoteMode
    ? remotePage === shownPage && remoteQuery.isLoading && !remoteData
    : isPaginating && pages.length === 0)
  const isRecomputing = !isRemoteMode && isPaginating && pages.length > 0
  const isBusy = Boolean(flip) || isInitialLoading || isPullingRemote || isRecomputing

  const remoteEntryFor = useCallback(
    (p) => (p >= 1 ? queryClient.getQueryData(['book-reader-page', endpoint, p]) : null),
    [endpoint, queryClient],
  )

  const samplePageFor = useCallback((idx) => pages[idx] || null, [pages])

  const faceQuotesFor = useCallback(
    (pageNum) =>
      allHighlights
        .map((h, i) => ({ quote: h.quote, index: i }))
        .filter((h) => Number(h.page) === Number(pageNum)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allHighlights],
  )

  const renderFace = useCallback(
    (key) => {
      if (isRemoteMode) {
        const num = Number(key)
        const entry = remoteEntryFor(num)
        // Structure the extracted PDF text into typed blocks so headings,
        // quotes and front matter render bold/organized.
        const remoteChapter = entry?.text
          ? normalizeServerPageToChapter(entry, bookTitle, runningHeads)[0]
          : null
        const remoteBlocks = remoteChapter?.blocks.map((b, idx) => {
          const plain = b.text || (Array.isArray(b.lines) ? b.lines.join(' ') : '')
          const hasUnbreakable = /(?:https?:\/\/|www\.|\S+@\S+\.\S+)/.test(plain)
          return {
            ...b,
            noIndent: idx === 0 || b.noIndent,
            justify:
              b.type === 'p' &&
              plain.length >= 130 &&
              !hasUnbreakable &&
              !/^[A-Z0-9 ,.'’\-–—:;()]+$/.test(plain.trim()),
          }
        })
        return (
          <PageFace
            isRemote
            remoteBlocks={remoteBlocks}
            frontMatter={Boolean(remoteChapter && remoteChapter.kind !== 'body')}
            folio={num}
            fontSize={fontSize}
            measureHeight={area.height}
            themeConfig={t}
            quotes={faceQuotesFor(num)}
            onRemoveHighlight={removeHighlight}
          />
        )
      }
      const idx = Number(key)
      const page = samplePageFor(idx)
      return (
        <PageFace
          page={page}
          fontSize={fontSize}
          lang={lang}
          measureWidth={area.width}
          measureHeight={area.height}
          themeConfig={t}
          quotes={faceQuotesFor(page?.pageNumber || 0)}
          onRemoveHighlight={removeHighlight}
          dimmed={isRecomputing}
        />
      )
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allHighlights, area, bookTitle, faceQuotesFor, fontSize, isRecomputing, isRemoteMode, lang, remoteEntryFor, removeHighlight, runningHeads, samplePageFor, t],
  )

  // Watchdog: if the flip animation is interrupted (tab switch,
  // resize, reduced-motion change) onAnimationComplete may never
  // fire, leaving a blank/stuck leaf. Force-finish shortly after.
  useEffect(() => {
    if (!flip) return undefined
    const id = setTimeout(() => finishFlipRef.current?.(), FLIP_MS + 250)
    return () => clearTimeout(id)
  }, [flip])

  const finishFlip = useCallback(() => {
    const current = flipRef.current
    if (!current) return
    setFlip(null)
    if (isRemoteMode) {
      setShownPage(current.to)
    } else {
      commitSamplePage(current.to)
    }
  }, [commitSamplePage, isRemoteMode])

  const finishFlipRef = useRef(null)
  finishFlipRef.current = finishFlip

  const goToSample = useCallback(
    (idx) => {
      if (isRemoteMode || flip || pages.length === 0) return
      const to = Math.max(0, Math.min(pages.length - 1, idx))
      if (to === shownIdx) return
      if (prefersReducedMotion) {
        commitSamplePage(to)
        return
      }
      setFlip({ dir: to > shownIdx ? 1 : -1, from: shownIdx, to })
    },
    [commitSamplePage, flip, isRemoteMode, pages.length, prefersReducedMotion, shownIdx],
  )

  const handlePrev = useCallback(() => {
    if (flip || isInitialLoading) return
    if (isRemoteMode) {
      if (isPullingRemote || !remoteData || shownPage <= 1) return
      setRemotePage((p) => Math.max(1, p - 1))
      return
    }
    goToSample(shownIdx - 1)
  }, [flip, goToSample, isInitialLoading, isPullingRemote, isRemoteMode, remoteData, shownIdx, shownPage])

  const handleNext = useCallback(() => {
    if (flip || isInitialLoading) return
    if (isRemoteMode) {
      if (isPullingRemote || !remoteData) return
      if (remoteTotalPages > 0 && remotePage >= remoteTotalPages) return
      setRemotePage((p) => p + 1)
      return
    }
    goToSample(shownIdx + 1)
  }, [flip, goToSample, isInitialLoading, isPullingRemote, isRemoteMode, remoteData, remotePage, remoteTotalPages, shownIdx])

  const handleSelectChapter = useCallback(
    (ch) => {
      if (isRemoteMode || !ch || flip) return
      goToSample(ch.startPageIndex)
    },
    [flip, goToSample, isRemoteMode],
  )

  const handleSelectRemoteChapter = useCallback(
    (page) => {
      if (!isRemoteMode || flip || isPullingRemote) return
      const target = Math.max(1, Math.min(remoteTotalPages || page, page))
      if (target !== remotePage) setRemotePage(target)
    },
    [flip, isPullingRemote, isRemoteMode, remotePage, remoteTotalPages],
  )

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const tag = e.target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        handleNext()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        handlePrev()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleNext, handlePrev])

  // ---------------------------------------------------------------------------
  // Text-selection → highlight popover
  // ---------------------------------------------------------------------------
  // Returns the selected quote text, or null. In highlight mode the caller
  // saves it immediately; otherwise the floating pill is shown instead.
  const readSelection = useCallback((autoApply = false) => {
    const sel = window.getSelection()
    const text = sel && !sel.isCollapsed ? sel.toString().trim() : ''
    const art = articleRef.current
    if (!text || text.length <= 3 || text.length > 600 || !art || !sel.anchorNode || !art.contains(sel.anchorNode)) {
      setHlPop(null)
      return null
    }
    if (autoApply) return text
    const rect = sel.getRangeAt(0).getBoundingClientRect()
    if (!rect.width && !rect.height) {
      setHlPop(null)
      return null
    }
    setHlPop({ x: rect.left + rect.width / 2, y: Math.max(10, rect.top), quote: text })
    return text
  }, [])

  const applySelection = useCallback(() => {
    const quote = readSelection(highlightMode)
    if (quote && highlightMode) {
      void saveHighlight(quote)
      setHlPop(null)
      window.getSelection()?.removeAllRanges()
    }
  }, [highlightMode, readSelection, saveHighlight])

  const clearSelectionUi = useCallback(() => {
    setHlPop(null)
    window.getSelection()?.removeAllRanges()
  }, [])

  // Pinch-to-zoom for the text reader: a two-finger pinch scales the font
  // size (applied once, on release, so re-pagination runs a single time).
  const pinchFontRef = useRef(null)

  const onTouchStart = (e) => {
    if (e.touches?.length === 2) {
      const [a, b] = e.touches
      pinchFontRef.current = {
        dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        fontSize,
      }
      touchStartRef.current = null
      return
    }
    const touch = e.changedTouches?.[0]
    if (touch) touchStartRef.current = { x: touch.clientX, y: touch.clientY }
  }

  const onTouchMove = (e) => {
    if (e.touches?.length !== 2 || !pinchFontRef.current) return
    const [a, b] = e.touches
    pinchFontRef.current.ratio = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / Math.max(1, pinchFontRef.current.dist)
  }

  const onTouchEnd = (e) => {
    if (pinchFontRef.current) {
      const { ratio, fontSize: startFont } = pinchFontRef.current
      pinchFontRef.current = null
      touchStartRef.current = null
      if (ratio && Math.abs(ratio - 1) > 0.08) {
        setFontSize(clampFontSize(Math.round(startFont * ratio)))
      }
      return
    }
    const start = touchStartRef.current
    const touch = e.changedTouches?.[0]
    touchStartRef.current = null
    if (!start || !touch || (e.touches && e.touches.length > 0)) return

    // A text selection (long-press) wins over the swipe-to-turn gesture.
    if (readSelection(highlightMode)) {
      if (highlightMode) applySelection()
      return
    }

    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy)) return
    if (dx < 0) handleNext()
    else handlePrev()
  }

  // ---------------------------------------------------------------------------
  // Display values for the bars
  // ---------------------------------------------------------------------------
  const totalPageCount = isRemoteMode
    ? Math.max(1, remoteTotalPages || 1)
    : Math.max(1, pages.length)

  const currentLabel = isRemoteMode
    ? String(shownPage ?? remotePage)
    : pages[shownIdx]?.printedLabel || String(pages[shownIdx]?.pageNumber || shownIdx + 1)
  const totalLabel = isRemoteMode
    ? String(remoteTotalPages || 1)
    : (() => {
        const last = pages[pages.length - 1]
        return last?.printedLabel || String(pages.length)
      })()

  const statusLine = isInitialLoading
    ? 'Opening book…'
    : isPullingRemote
      ? `Pulling page ${remotePage}…`
      : isRecomputing
        ? 'Re-paginating layout…'
        : 'Swipe or use arrow keys to turn pages'

  const canGoPrev = isRemoteMode
    ? shownPage != null && shownPage > 1 && !flip && !isPullingRemote
    : shownIdx > 0 && !flip && pages.length > 0
  const canGoNext = isRemoteMode
    ? Boolean(remoteData) &&
      (remoteTotalPages > 0 ? remotePage < remoteTotalPages : true) &&
      !flip &&
      !isPullingRemote
    : pages.length > 0 && shownIdx < pages.length - 1 && !flip

  const activeChapterId = isRemoteMode
    ? ''
    : pages[shownIdx]?.chapterId || chaptersMeta[0]?.id || ''

  // Unified chapter picker items for both content modes.
  const chapterItems = isRemoteMode
    ? remoteChapters
    : chaptersMeta.map((ch) => ({
        key: ch.id,
        title: ch.title,
        page: (ch.startPageIndex ?? 0) + 1,
      }))
  const showChapterPicker = chapterItems.length > (isRemoteMode ? 0 : 1)

  const activeRemoteChapterPage = isRemoteMode
    ? [...remoteChapters].reverse().find((c) => c.page <= (shownPage ?? remotePage))?.page ?? 1
    : 0

  // ---------------------------------------------------------------------------
  // Audio reader — speaks only the book's own text, page by page, and keeps
  // going across page turns until the book ends or the user stops it.
  // ---------------------------------------------------------------------------
  const currentSpeechText = useMemo(() => {
    if (isRemoteMode) {
      const num = shownPage ?? remotePage
      const entry = num != null ? remoteEntryFor(num) : null
      if (!entry?.text) return ''
      const chapter = normalizeServerPageToChapter(entry, bookTitle, runningHeads)[0]
      return blocksToSpeechText(chapter?.blocks || [])
    }
    const page = pages[shownIdx]
    return page ? blocksToSpeechText(page.blocks || []) : ''
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookTitle, isRemoteMode, pages, remoteData, remoteEntryFor, remotePage, runningHeads, shownIdx, shownPage])

  const [speechActive, setSpeechActive] = useState(false)
  const lastSpeechTextRef = useRef('')
  const speechAdvanceRef = useRef(null)

  speechAdvanceRef.current = () => {
    if (canGoNext && !isBusy) {
      handleNext()
      return
    }
    setSpeechActive(false)
  }

  const speech = useSpeechReader({ onQueueEnd: () => speechAdvanceRef.current?.() })

  // Speak each new page's text while the reader is active. Pausing freezes
  // auto-advance too; resuming replays the current page's text.
  useEffect(() => {
    if (!speechActive || speech.paused || !currentSpeechText) return
    if (currentSpeechText === lastSpeechTextRef.current) return
    lastSpeechTextRef.current = currentSpeechText
    speech.play(currentSpeechText)
  }, [currentSpeechText, speech, speechActive, speech.paused])

  const onSpeechToggle = useCallback(() => {
    if (!speechActive) {
      if (!currentSpeechText) return
      // Start inside this tap: iOS Safari only allows speechSynthesis
      // begun in a user gesture; playing from the effect stayed silent.
      lastSpeechTextRef.current = currentSpeechText
      setSpeechActive(true)
      speech.play(currentSpeechText)
      return
    }
    if (speech.paused) {
      speech.resume()
      return
    }
    if (speech.speaking) {
      speech.pause()
      return
    }
    // Idle between pages — replay the current page's text.
    lastSpeechTextRef.current = currentSpeechText
    speech.play(currentSpeechText)
  }, [currentSpeechText, speech, speechActive])

  const onSpeechStop = useCallback(() => {
    speech.stop()
    setSpeechActive(false)
    lastSpeechTextRef.current = ''
  }, [speech])

  // Stop talking if the reader unmounts or the book changes.
  useEffect(() => () => speech.stop(), [speech.stop])

  // Exact available-height measurement for the embedded (non-focus) reader:
  // the shell fills everything between its top edge and the bottom of the
  // viewport so the book uses the full screen on desktop and mobile.
  const shellRef = useRef(null)
  const [shellHeight, setShellHeight] = useState(0)

  useEffect(() => {
    if (focusMode) {
      setShellHeight(0)
      return undefined
    }
    const el = shellRef.current
    if (!el || typeof window === 'undefined') return undefined

    const apply = () => {
      const docTop = el.getBoundingClientRect().top + window.scrollY
      const main = el.closest('main')
      const mainPadBottom = main ? parseFloat(window.getComputedStyle(main).paddingBottom) || 0 : 0
      const h = Math.floor(window.innerHeight - docTop - mainPadBottom - 8)
      setShellHeight(h >= 380 ? h : 0)
    }

    apply()
    const raf = requestAnimationFrame(apply)
    window.addEventListener('resize', apply)
    window.addEventListener('orientationchange', apply)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', apply)
      window.removeEventListener('orientationchange', apply)
    }
  }, [focusMode])

  const [tocOpen, setTocOpen] = useState(false)

  const btnCls = `inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-40 ${t.border} ${t.buttonHover} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current`

  return (
    <div
      ref={shellRef}
      style={focusMode
        ? { paddingTop: 'max(48px, env(safe-area-inset-top))' }
        : shellHeight ? { height: `${shellHeight}px` } : undefined}
      className={[
        'flex w-full flex-col gap-2',
        focusMode
          ? 'fixed inset-0 z-[100] h-[100dvh] overflow-hidden px-0 pb-0 reader-canvas reader-focus-mobile'
          : shellHeight
            ? 'relative min-h-0'
            : 'relative min-h-[calc(100dvh-10rem)]',
      ].join(' ')}
    >
      {/* Header: back link + focus/actions (hidden in focus mode — the book
          owns the whole screen there; Exit Focus floats + ESC exits) */}
      {!focusMode && (
      <div className="reader-head mx-auto w-full max-w-5xl shrink-0">
        <div className="reader-head-row">
          {backTo && (
            <ReaderBack className="reader-back" to={backTo} label={`Back to ${backLabel || 'library'}`}>
              <Icon name="arrowL" />
            </ReaderBack>
          )}
          <span className="reader-head-title" title={bookTitle}>{bookTitle}</span>
        </div>
        <div className="reader-head-actions">
          {onToggleFocusMode && (
            <button type="button" onClick={onToggleFocusMode} className="reader-action-btn" aria-label="Focus Mode">
              <Icon name="focus" />
              Focus
            </button>
          )}
          {headerActions}
        </div>
      </div>
      )}

      {/* Floating exit control — the only chrome in focus mode */}
      {focusMode && onToggleFocusMode && (
        <button type="button" onClick={onToggleFocusMode} className="focus-exit" aria-label="Exit focus mode" aria-keyshortcuts="Escape" title="Exit focus mode (Esc)">
          Exit Focus
        </button>
      )}

      {/* Reader card — same chrome as the Bible commentary reader */}
      <section
        className={[
          'mx-auto flex min-h-0 w-full flex-1 flex-col overflow-hidden',
          focusMode ? 'max-w-none rounded-none border-0 shadow-none' : 'max-w-5xl rounded-[18px] border shadow-sm',
          t.border,
          t.surface,
          `book-theme-${theme}`,
        ].join(' ')}
      >
        {/* Top bar: Prev / Page X of N / Next */}
        <div
          className={[
            'reader-mobile-chrome sticky top-0 z-10 flex items-center justify-between gap-2 border-b px-3 py-2 backdrop-blur sm:px-4',
            t.border,
            'bg-inherit',
          ].join(' ')}
        >
          <button type="button" className={btnCls} onClick={handlePrev} disabled={!canGoPrev || isBusy} aria-label="Previous page">
            <span aria-hidden="true">&larr;</span>
            <span className="hidden sm:inline">Prev</span>
          </button>
          <div className="min-w-0 flex-1 text-center leading-tight" aria-live="polite">
            <div className="m-0 text-[13px] font-semibold tabular-nums">
              Page {currentLabel} / {totalLabel}
            </div>
            <div className="hidden text-[11px] opacity-60 sm:block">{statusLine}</div>
          </div>
          <button type="button" className={btnCls} onClick={handleNext} disabled={!canGoNext || isBusy} aria-label="Next page">
            <span className="hidden sm:inline">Next</span>
            <span aria-hidden="true">&rarr;</span>
          </button>
        </div>

        {/* Controls strip: chapters, font size, drop cap, theme */}
        <div
          className={[
            'reader-controls-strip hidden flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3 py-1.5 sm:flex sm:px-4',
            t.border,
            'bg-inherit',
          ].join(' ')}
        >
          {showChapterPicker && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setTocOpen((o) => !o)}
                aria-expanded={tocOpen}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium ${t.border} ${t.buttonHover} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current`}
              >
                {remoteChaptersQuery.isLoading && isRemoteMode ? 'Chapters…' : 'Chapters'}
                <span aria-hidden="true" className="text-[10px] opacity-70">{tocOpen ? '▲' : '▼'}</span>
              </button>
              {tocOpen && (
                <div
                  role="menu"
                  aria-label="Chapters"
                  className={`absolute left-0 top-full z-30 mt-1.5 max-h-72 w-64 overflow-y-auto rounded-xl border p-1.5 shadow-xl ${t.controlSurface}`}
                >
                  {chapterItems.map((item) => {
                    const active = isRemoteMode
                      ? item.page === activeRemoteChapterPage
                      : item.key === activeChapterId
                    return (
                      <button
                        key={item.key}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setTocOpen(false)
                          if (isRemoteMode) {
                            handleSelectRemoteChapter(item.page)
                          } else {
                            const ch = chaptersMeta.find((c) => c.id === item.key)
                            if (ch) handleSelectChapter(ch)
                          }
                        }}
                        className={`flex w-full items-baseline justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-book ${active ? t.activePill : t.buttonHover} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current`}
                      >
                        <span className="truncate">{item.title}</span>
                        <span className="shrink-0 text-[11px] tabular-nums opacity-65">
                          p.{item.page}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* Font size */}
          <div className={`inline-flex items-center overflow-hidden rounded-xl border ${t.border}`} role="group" aria-label="Font size">
            <button
              type="button"
              onClick={() => setFontSize((f) => clampFontSize(f - 2))}
              disabled={fontSize <= MIN_FONT_SIZE}
              aria-label="Decrease font size"
              className={`px-2.5 py-1.5 text-xs font-semibold disabled:opacity-40 ${t.buttonHover} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current`}
            >
              A-
            </button>
            <span className={`border-x px-2 py-1.5 text-[11px] tabular-nums opacity-75 ${t.border}`}>
              {fontSize}px
            </span>
            <button
              type="button"
              onClick={() => setFontSize((f) => clampFontSize(f + 2))}
              disabled={fontSize >= MAX_FONT_SIZE}
              aria-label="Increase font size"
              className={`px-2.5 py-1.5 text-xs font-semibold disabled:opacity-40 ${t.buttonHover} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current`}
            >
              A+
            </button>
          </div>

          {/* Highlight mode toggle — select text to mark it instantly */}
          <button
            type="button"
            onClick={toggleHighlightMode}
            aria-pressed={highlightMode}
            title={highlightMode ? 'Highlight mode on — select text to mark it' : 'Highlight mode off'}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current ${highlightMode ? t.activePill : `${t.border} ${t.buttonHover}`}`}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9 11-6 6v3h9l3-3" />
              <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
            </svg>
            <span className="hidden sm:inline">Highlight</span>
          </button>

          {!isRemoteMode && (
            <button
              type="button"
              onClick={() => setDropCap((d) => !d)}
              aria-pressed={dropCap}
              title="Toggle drop caps"
              className={`rounded-xl border px-2.5 py-1.5 text-xs font-book font-bold ${dropCap ? t.activePill : `${t.border} ${t.buttonHover}`} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current`}
            >
              Drop Cap
            </button>
          )}

          {/* Theme switcher */}
          <div className={`ml-auto inline-flex items-center gap-1 rounded-xl border p-1 ${t.border}`} role="group" aria-label="Reading theme">
            {THEME_OPTIONS.map((opt) => {
              const active = theme === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTheme(opt.id)}
                  aria-pressed={active}
                  aria-label={`${opt.label} theme`}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors motion-reduce:transition-none ${active ? t.activePill : t.buttonHover} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current`}
                >
                  <span className={`h-2.5 w-2.5 rounded-full border ${opt.swatch}`} aria-hidden="true" />
                  <span className="hidden sm:inline">{opt.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Reading surface with 3D page-flip */}
        <div
          ref={articleRef}
          className="reader-reading-surface relative min-h-0 flex-1 overflow-hidden"
          style={{ perspective: '1600px', touchAction: 'pan-y pinch-zoom' }}
          onMouseUp={applySelection}
          onMouseDown={() => setHlPop(null)}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
          {/* Column-width probe (mirrors the reading column for pagination) */}
          <div
            ref={probeRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 mx-auto h-0 w-full max-w-[720px]"
          />

          {/* Under-layer: the page revealed once the leaf lands */}
          <div className={`absolute inset-0 ${t.surface}`}>
            {flip ? renderFace(flip.to) : currentKey != null ? renderFace(currentKey) : renderFace(isRemoteMode ? remotePage : 0)}
          </div>

          {/* Flipping leaf: front = departing page, back = arriving page */}
          {flip && (
            <motion.div
              aria-hidden="true"
              className={`absolute inset-0 z-20 [transform-style:preserve-3d] ${t.surface}`}
              style={{ transformOrigin: flip.dir === 1 ? 'left center' : 'right center' }}
              initial={{ rotateY: 0 }}
              animate={{ rotateY: flip.dir === 1 ? -180 : 180 }}
              transition={{ duration: FLIP_MS / 1000, ease: [0.45, 0, 0.25, 1] }}
              onAnimationComplete={finishFlip}
            >
              <div className="absolute inset-0 [backface-visibility:hidden]">
                {renderFace(flip.from)}
              </div>
              <div
                className="absolute inset-0 [backface-visibility:hidden]"
                style={{ transform: 'rotateY(180deg)' }}
              >
                {renderFace(flip.to)}
              </div>
            </motion.div>
          )}

          {/* Audio reader — floats above the page, reads only book text */}
          <div className="reader-mobile-chrome pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center">
            <div className="pointer-events-auto">
              <SpeechBar
                speech={speech}
                active={speechActive}
                onToggle={onSpeechToggle}
                onStop={onSpeechStop}
              />
            </div>
          </div>
        </div>

        {/* Bottom bar: Previous / X of N / Next */}
        <div
          className={[
            'reader-mobile-chrome sticky bottom-0 z-10 hidden items-center justify-between gap-2 border-t px-3 py-2.5 backdrop-blur sm:flex sm:px-4 pb-[calc(10px+env(safe-area-inset-bottom))]',
            t.border,
            'bg-inherit',
          ].join(' ')}
        >
          <button type="button" className={btnCls} onClick={handlePrev} disabled={!canGoPrev || isBusy}>
            &larr; Previous
          </button>
          <span className="m-0 text-[11px] tabular-nums opacity-50">
            {currentLabel} / {totalLabel}
          </span>
          <button type="button" className={btnCls} onClick={handleNext} disabled={!canGoNext || isBusy}>
            Next &rarr;
          </button>
        </div>
      </section>

      {/* Floating highlight button (appears over a text selection) */}
      {hlPop && (
        <button
          type="button"
          className="highlight-btn"
          style={{ left: hlPop.x, top: hlPop.y - 46 }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            void saveHighlight(hlPop.quote)
            clearSelectionUi()
          }}
        >
          Highlight
        </button>
      )}
    </div>
  )
}

/**
 * Route-aware BookReader page.
 * - `/books/:bookId`: opens the selected real HOREMOW library book.
 *   No sample/fallback book exists; missing or file-less books say so.
 */
export default function BookReader() {
  const { bookId } = useParams()
  const { isAuthenticated } = useAuth()
  const { toggleTheme } = useTheme()
  const [focusMode, setFocusMode] = useState(false)

  // Leaving the reader: always release the body scroll lock so the
  // previous page is visible immediately (no blank until reload).
  useEffect(() => () => { document.body.style.overflow = '' }, [])

  useEffect(() => {
    if (!focusMode) return undefined
    const previousBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setFocusMode(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousBodyOverflow
    }
  }, [focusMode])

  const booksQuery = useBooksQuery()
  const allBooks = booksQuery.data || []
  const book = allBooks.find((b) => b.id === bookId)
  const { progress, update, markCompleted } = useBookProgress()
  const saved = progress[bookId] || {}
  const [syncError, setSyncError] = useState('')


  const handleRemotePageChange = useCallback(
    (page, total) => {
      if (!bookId) return
      const percent = total ? Math.min(100, Math.round((page / total) * 100)) : undefined
      update(bookId, { page, ...(percent !== undefined ? { percent } : {}) }).catch((err) => {
        setSyncError(errorMessage(err))
      })
    },
    [bookId, update],
  )

  // A book with a PDF always opens the original PDF (no text mode).
  // Cleaned structured content is only the fallback for a book with no
  // PDF file, so it is not even fetched for PDF books.
  const contentQuery = useBookContent(bookId, { enabled: Boolean(book && !book.pdf) })
  const cleanedChapters = useMemo(() => {
    const chapters = contentQuery.data?.chapters
    if (!Array.isArray(chapters) || !chapters.length) return null
    return chapters.map((ch, i) => ({
      id: `${bookId}-clean-${i}`,
      number: i + 1,
      title: String(ch.title || '').replace(/^chapter\s+\S+\s*/i, ''),
      hideChapterBanner: (ch.blocks || []).some((b) => b.type === 'h1'),
      blocks: ch.blocks || [],
    }))
  }, [bookId, contentQuery.data])

  const cleanedTotalBlocks = useMemo(
    () => (cleanedChapters || []).reduce((n, ch) => n + ch.blocks.length, 0),
    [cleanedChapters],
  )

  // Anchor by block index: first block whose source PDF pages include the
  // saved reading page.
  const initialContentBlock = useMemo(() => {
    if (!cleanedChapters || !saved.page) return null
    for (const ch of cleanedChapters) {
      const blockIndex = ch.blocks.findIndex((b) => (b.pages || []).includes(Number(saved.page)))
      if (blockIndex >= 0) return { chapterId: ch.id, blockIndex }
    }
    return null
  }, [cleanedChapters, saved.page])

  const handleContentBlockChange = useCallback(
    ({ chapterId, blockIndex, srcPage }) => {
      if (!bookId || !cleanedChapters || !srcPage) return
      let global = 0
      for (const ch of cleanedChapters) {
        if (ch.id === chapterId) { global += blockIndex; break }
        global += ch.blocks.length
      }
      const percent = cleanedTotalBlocks ? Math.min(100, Math.round((global / cleanedTotalBlocks) * 100)) : undefined
      update(bookId, { page: srcPage, ...(percent !== undefined ? { percent } : {}) }).catch((err) => {
        setSyncError(errorMessage(err))
      })
    },
    [bookId, cleanedChapters, cleanedTotalBlocks, update],
  )

  if (booksQuery.isLoading && !book) {
    return (
      <AppShell>
        <main className="max-w-7xl mx-auto pb-4">
          <PhysicalBookReader
            key={`loading-${bookId}`}
            book={{ id: bookId, title: 'Opening book…', author: '', chapters: [] }}
            isLoading
            backTo="/books"
            backLabel="Library"
          />
        </main>
      </AppShell>
    )
  }

  if (!book) {
    return (
      <AppShell>
        <main className="p-10 max-w-2xl mx-auto">
          <h1 className="font-book text-2xl font-bold mb-3">
            {booksQuery.isError ? 'Could not open the library' : 'Book not found'}
          </h1>
          {booksQuery.isError && <p className="sub mb-4">{errorMessage(booksQuery.error)}</p>}
          <div className="flex flex-wrap gap-3">
            <ReaderBack className="btn pri" to="/books" label="Back to books">Back to books</ReaderBack>
          </div>
        </main>
      </AppShell>
    )
  }

  const completionControl = (
    <button
      className={`reader-action-btn${saved.completed ? ' is-completed' : ''}`}
      type="button"
      onClick={() => markCompleted(bookId, !saved.completed)}
      title={saved.completed ? 'Unmark as completed' : 'Mark as completed'}
      aria-pressed={Boolean(saved.completed)}
    >
      <Icon name="check" />
      {saved.completed ? 'Done · Undo' : 'Done'}
    </button>
  )

  const readerNode = (
    <>
      {syncError && <p className="form-error mb-2">{syncError}</p>}
      {!book.pdf && cleanedChapters ? (
        <PhysicalBookReader
          key={`${bookId}-cleaned`}
          book={{ ...book, chapters: cleanedChapters }}
          endpoint={null}
          initialContentBlock={initialContentBlock}
          onContentBlockChange={handleContentBlockChange}
          backTo="/books"
          backLabel="Library"
          focusMode={focusMode}
          onToggleFocusMode={() => setFocusMode((f) => !f)}
          headerActions={completionControl}
        />
      ) : !book.pdf && contentQuery.isLoading ? (
        <PhysicalBookReader
          key={`loading-content-${bookId}`}
          book={{ id: bookId, title: 'Opening book…', author: '', chapters: [] }}
          isLoading
          backTo="/books"
          backLabel="Library"
        />
      ) : book.pdf ? (
        <div className="reader-wrap">
          {!focusMode && (
            <>
              <header className="reader-topbar">
                <ReaderBack className="reader-back" to="/books" label="Back to library">
                  <Icon name="arrowL" />
                </ReaderBack>
                <h1 className="reader-topbar-title" title={book.title}>{book.title}</h1>
                <button
                  type="button"
                  className="reader-theme-btn"
                  aria-label="Switch theme"
                  title="Switch theme"
                  onClick={toggleTheme}
                >
                  <Icon name="sun" className="i sun" />
                  <Icon name="moon" className="i moon" />
                </button>
              </header>
              <div className="reader-actions">
                <button
                  className="reader-action-btn"
                  type="button"
                  onClick={() => setFocusMode(true)}
                  aria-label="Focus Mode"
                >
                  <Icon name="focus" />
                  Focus
                </button>
                {completionControl}
              </div>
            </>
          )}
          <PdfImageReader
            fileEndpoint={`/books/${bookId}/file`}
            speechEndpoint={`/books/${bookId}/pages`}
            initialPage={Math.max(1, Number(saved.page) || 1)}
            onPageChange={handleRemotePageChange}
            title={book.title}
            focusMode={focusMode}
            onToggleFocusMode={() => setFocusMode((current) => !current)}
          />
        </div>
      ) : (
        <section className="card" style={{ marginTop: 16 }}>
          <h2>{book.title}</h2>
          <p className="sub">
            No readable file has been uploaded for this book yet, so there is
            nothing to open. An admin can add the PDF from the Admin page.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
            <ReaderBack className="btn pri" to="/books" label="Back to books">Back to books</ReaderBack>
            {completionControl}
          </div>
        </section>
      )}
    </>
  )

  return (
    <AppShell bare>
      <main className="reader-main">
        {readerNode}
      </main>
    </AppShell>
  )
}
