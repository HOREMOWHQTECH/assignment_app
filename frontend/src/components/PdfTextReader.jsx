import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, errorMessage } from '../api/client.js'
import { useSpeechReader } from '../hooks/useSpeechReader.js'
import SpeechBar from './SpeechBar.jsx'

const PAGE_WINDOW_SIZE = 6
const PAGE_STALE_TIME_MS = 30 * 60_000
const PAGE_GC_TIME_MS = 60 * 60_000

function pageWindowKey(endpoint, startPage) {
  return ['pdf-reader-window', endpoint, startPage]
}

async function fetchPageWindow(endpoint, startPage, signal) {
  const data = await api(`${endpoint}?page=${startPage}&count=${PAGE_WINDOW_SIZE}`, { signal })
  const totalPages = Math.max(0, Number(data.totalPages) || 0)
  const pages = Array.isArray(data.pages) && data.pages.length > 0
    ? data.pages.map((item) => ({
        page: Math.max(1, Number(item.page) || 1),
        text: item.text || '',
      }))
    : [{
        page: Math.max(1, Number(data.page) || startPage),
        text: data.text || '',
      }]

  return {
    title: data.title || '',
    totalPages,
    pages,
  }
}

/**
 * Protected PDF text reader shared by books and commentaries.
 * The server extracts and persists page windows; TanStack Query keeps those
 * same six-page windows in the browser and warms the adjacent windows ahead.
 */
export default function PdfTextReader({ endpoint, initialPage = 1, onPageChange, title = 'Document' }) {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(Math.max(1, Number(initialPage) || 1))
  const touchRef = useRef(null)
  const onPageChangeRef = useRef(onPageChange)
  const lastNotifiedPageRef = useRef('')
  onPageChangeRef.current = onPageChange

  useEffect(() => {
    const nextPage = Math.max(1, Number(initialPage) || 1)
    setPage((current) => (current === nextPage ? current : nextPage))
  }, [endpoint, initialPage])

  const windowStart = Math.floor((page - 1) / PAGE_WINDOW_SIZE) * PAGE_WINDOW_SIZE + 1
  const pageQuery = useQuery({
    queryKey: pageWindowKey(endpoint, windowStart),
    queryFn: ({ signal }) => fetchPageWindow(endpoint, windowStart, signal),
    enabled: Boolean(endpoint),
    staleTime: PAGE_STALE_TIME_MS,
    gcTime: PAGE_GC_TIME_MS,
  })

  const totalPages = pageQuery.data?.totalPages || 0
  const pageData = pageQuery.data?.pages.find((item) => item.page === page) || null
  const isSwitching = pageQuery.isFetching && !pageData
  const error = pageQuery.error && !pageData ? errorMessage(pageQuery.error) : ''

  // A request for one page returns a six-page window. Warm adjacent windows
  // once we know the document bounds, so typical next/previous turns are local.
  useEffect(() => {
    if (!endpoint || !totalPages) return

    const adjacentStarts = [windowStart - PAGE_WINDOW_SIZE, windowStart + PAGE_WINDOW_SIZE]
      .filter((start) => start >= 1 && start <= totalPages)

    for (const start of adjacentStarts) {
      void queryClient.prefetchQuery({
        queryKey: pageWindowKey(endpoint, start),
        queryFn: ({ signal }) => fetchPageWindow(endpoint, start, signal),
        staleTime: PAGE_STALE_TIME_MS,
        gcTime: PAGE_GC_TIME_MS,
      })
    }
  }, [endpoint, queryClient, totalPages, windowStart])

  // Correct out-of-range saved links after the first response reveals the total.
  useEffect(() => {
    if (totalPages > 0 && page > totalPages) setPage(totalPages)
  }, [page, totalPages])

  useEffect(() => {
    if (!pageData) return
    const notifyKey = `${endpoint}:${pageData.page}`
    if (lastNotifiedPageRef.current === notifyKey) return
    lastNotifiedPageRef.current = notifyKey
    onPageChangeRef.current?.(pageData.page)
  }, [endpoint, pageData])

  const goTo = (next) => {
    const value = Math.min(totalPages || Number.POSITIVE_INFINITY, Math.max(1, Number(next) || 1))
    if (Number.isFinite(value) && value !== page) setPage(value)
  }

  const onTouchStart = (event) => {
    const touch = event.changedTouches?.[0]
    if (!touch) return
    touchRef.current = { x: touch.clientX, y: touch.clientY }
  }

  const onTouchEnd = (event) => {
    const start = touchRef.current
    const touch = event.changedTouches?.[0]
    touchRef.current = null
    if (!start || !touch) return

    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy)) return
    if (dx < 0) goTo(page + 1)
    else goTo(page - 1)
  }

  const displayPage = pageData?.page || page
  const canGoNext = totalPages ? page < totalPages : Boolean(pageData)

  // Audio reader — speaks only the extracted page text and auto-advances
  // through the document until it ends or the user stops it.
  const speechText = useMemo(
    () => (pageData?.text ? pageData.text.replace(/\s+/g, ' ').trim() : ''),
    [pageData],
  )
  const [speechActive, setSpeechActive] = useState(false)
  const lastSpeechTextRef = useRef('')

  const speech = useSpeechReader({
    onQueueEnd: () => {
      if (canGoNext) goTo(page + 1)
      else setSpeechActive(false)
    },
  })

  useEffect(() => {
    if (!speechActive || speech.paused || !speechText) return
    if (speechText === lastSpeechTextRef.current) return
    lastSpeechTextRef.current = speechText
    speech.play(speechText)
  }, [speech, speechActive, speech.paused, speechText])

  const onSpeechToggle = () => {
    if (!speechActive) {
      lastSpeechTextRef.current = ''
      setSpeechActive(true)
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
    lastSpeechTextRef.current = ''
    speech.play(speechText)
  }

  const onSpeechStop = () => {
    speech.stop()
    setSpeechActive(false)
    lastSpeechTextRef.current = ''
  }

  useEffect(() => () => speech.stop(), [speech.stop])

  return (
    <section className="relative flex min-h-[min(720px,calc(100dvh-90px))] flex-col overflow-hidden rounded-[18px] border border-line bg-[#f8f5ef]">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-line bg-[#f8f5ef]/95 px-3 py-2.5 backdrop-blur">
        <button
          className="btn ghost sm min-w-11"
          type="button"
          onClick={() => goTo(page - 1)}
          disabled={page <= 1}
          aria-label="Previous page"
        >
          Prev
        </button>
        <div className="text-center leading-tight" aria-live="polite">
          <div className="sub m-0 text-[13px] text-[#333]">
            {totalPages ? `Page ${displayPage} / ${totalPages}` : `Page ${displayPage}`}
          </div>
          <div className="text-[11px] text-[#7a7468]">
            {isSwitching ? 'Loading next pages…' : 'Swipe left or right to turn pages'}
          </div>
        </div>
        <button
          className="btn ghost sm min-w-11"
          type="button"
          onClick={() => goTo(page + 1)}
          disabled={!canGoNext}
          aria-label="Next page"
        >
          Next
        </button>
      </div>

      <article
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        className="mx-auto w-full max-w-[860px] flex-1 whitespace-pre-wrap break-words px-5 pb-14 pt-7 font-book text-[18px] leading-[1.9] text-[#1d2430] sm:px-8"
        style={{ touchAction: 'pan-y' }}
        aria-busy={!pageData && pageQuery.isPending}
        aria-label={`Reading ${title}`}
      >
        {!pageData && pageQuery.isPending ? (
          <div className="space-y-4 py-4" aria-busy="true" aria-label={`Opening ${title}`}>
            <div className="sk sk-title w-1/2" />
            <div className="sk sk-line w-[96%]" />
            <div className="sk sk-line w-full" />
            <div className="sk sk-line w-[92%]" />
            <div className="sk sk-line w-[74%]" />
            <div className="sk sk-line mt-5 w-[95%]" />
            <div className="sk sk-line w-[88%]" />
            <p className="sub pt-2">Opening {title}…</p>
          </div>
        ) : error ? (
          <p className="form-error" role="alert">{error}</p>
        ) : pageData?.text ? (
          <div className={isSwitching ? 'opacity-60' : 'opacity-100'}>{pageData.text}</div>
        ) : pageData ? (
          <p className="sub">This page has no readable text (it may be a scanned image page). Try the next page.</p>
        ) : (
          <p className="sub">This page could not be loaded.</p>
        )}
      </article>

      <div className="sticky bottom-0 z-10 flex items-center justify-between gap-2 border-t border-line bg-[#f8f5ef]/95 px-3 py-3 pb-[calc(12px+env(safe-area-inset-bottom))] backdrop-blur sm:px-4">
        <button className="btn out sm min-w-24" type="button" onClick={() => goTo(page - 1)} disabled={page <= 1}>
          ← Previous
        </button>
        <span className="sub m-0 text-xs tabular-nums">{totalPages ? `${displayPage} / ${totalPages}` : displayPage}</span>
        <button className="btn pri sm min-w-24" type="button" onClick={() => goTo(page + 1)} disabled={!canGoNext}>
          Next →
        </button>
      </div>

      {/* Audio reader — floats above the page, reads only the page text */}
      <div className="pointer-events-none absolute inset-x-0 bottom-16 z-30 flex justify-center">
        <div className="pointer-events-auto">
          <SpeechBar speech={speech} active={speechActive} onToggle={onSpeechToggle} onStop={onSpeechStop} />
        </div>
      </div>
    </section>
  )
}
