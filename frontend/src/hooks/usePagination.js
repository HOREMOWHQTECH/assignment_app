import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getPlainTextFromRuns,
  parseInlineRuns,
  sliceRunsByPlainRange,
} from '../data/bookData.js'

/**
 * Shared Tailwind class definitions used identically by BOTH <Page /> and the
 * off-screen measuring div inside usePagination so line wrapping and heights match 1:1.
 */
/**
 * Real-book margin system (percentages of page width):
 * - spread pages: 8% outer / 13% inner gutter / 8% top / 10% bottom
 * - single page:  10% sides      / 8% top / 10% bottom
 * The measuring container always uses the spread padding so both facing
 * pages (identical 79% text width) are guaranteed to fit.
 */
export const PAGE_PAD = {
  spread: 'pl-[8%] pr-[13%] pt-[8%] pb-[10%]',
  single: 'px-[10%] pt-[8%] pb-[10%]',
  measure: 'pl-[8%] pr-[13%] pt-[8%] pb-[10%]',
}

export const PAGE_CLASSES = {
  shell: 'flex flex-col box-border font-book font-normal',
  header: 'mb-4 flex items-center justify-between gap-3 text-xs uppercase tracking-widest opacity-55 shrink-0 select-none',
  // Long extracted PDF pages can exceed the viewport on narrow screens. Keep
  // the paper frame fixed while allowing its text area to scroll to the end.
  viewport: 'book-page-viewport flex-1 min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain',
  flow: 'w-full book-prose leading-[1.65] hyphens-auto flow-root',
  footer: 'page-folio mt-4 pt-2 shrink-0 text-center text-[9px] font-bold tracking-[0.2em] tabular-nums text-[#9ca3af] select-none',
  chapterHeader: 'pt-[5em] mb-8 text-center select-none',
  chapterLabel: 'text-xs uppercase tracking-[0.25em] opacity-60 mb-2 font-medium',
  chapterTitle: 'h1 font-bold text-center tracking-wide leading-[1.25] max-w-none m-0',
  chapterDivider: 'mx-auto mt-5 flex items-center justify-center gap-3 w-32 opacity-40',
  h2: 'h2 font-bold mt-8 mb-3 text-left leading-[1.3]',
  h3: 'h3 font-semibold mt-6 mb-2 text-left leading-[1.3]',
  h3Numbered: 'h3 font-bold text-[1.05rem] mt-6 mb-2 text-center leading-[1.35]',
  pBase: 'p my-0 font-normal',
  tocItem: 'toc-item flex items-baseline gap-2 my-1',
  tocTitle: 'toc-title',
  tocLeader: 'toc-leader flex-1 border-b border-dotted border-current opacity-40',
  tocPage: 'toc-page tabular-nums opacity-70 shrink-0',
  quote: 'quote',
  pJustify: 'text-justify',
  pIndent: 'indent-[1.5em]',
  pNoIndent: 'indent-0',
  pDropCap: 'first-letter:float-left first-letter:text-5xl first-letter:font-bold first-letter:pr-2 first-letter:leading-none',
  pJustifyLast: '[text-align-last:justify]',
  blockquote: 'italic pl-6 border-l-2 border-ink/30 my-4 text-left',
  sceneBreak: 'my-6 text-center tracking-[0.5em] text-sm opacity-70 indent-0 select-none',
  // Front-matter block types
  titlePage: 'flex flex-col items-center justify-center text-center select-none min-h-[calc(var(--page-h,620px)*0.58)]',
  titlePageTitle: 'font-bold text-[2.1rem] leading-[1.2] tracking-wide max-w-none m-0',
  titlePageSubtitle: 'italic text-[1.05rem] opacity-80 mt-4 max-w-[85%] m-0',
  titlePageAuthor: 'uppercase tracking-[0.3em] text-[0.8rem] mt-12 opacity-75 m-0',
  titlePageDedication: 'italic opacity-70 mt-8 text-[0.9rem] max-w-[80%] m-0',
  imprint: 'pt-[calc(var(--page-h,620px)*0.30)] text-[0.82em] leading-[1.6] select-none',
  imprintLine: 'my-0',
  imprintGap: 'h-[0.9em]',
  epigraph: 'text-center italic my-6 opacity-85 max-w-[85%] mx-auto',
}

function appendRunsToElement(el, runs) {
  el.textContent = ''
  for (const run of runs) {
    if (!run.text) continue
    if (run.bold && run.italic) {
      const strong = document.createElement('strong')
      const em = document.createElement('em')
      em.textContent = run.text
      strong.appendChild(em)
      el.appendChild(strong)
    } else if (run.bold) {
      const strong = document.createElement('strong')
      strong.textContent = run.text
      el.appendChild(strong)
    } else if (run.italic) {
      const em = document.createElement('em')
      em.textContent = run.text
      el.appendChild(em)
    } else {
      el.appendChild(document.createTextNode(run.text))
    }
  }
}

function createBlockElement(block) {
  if (block.type === 'toc-item') {
    const row = document.createElement('div')
    row.className = PAGE_CLASSES.tocItem
    const titleEl = document.createElement('span')
    titleEl.className = PAGE_CLASSES.tocTitle
    titleEl.textContent = block.title || block.text || ''
    const leader = document.createElement('span')
    leader.className = PAGE_CLASSES.tocLeader
    leader.setAttribute('aria-hidden', 'true')
    const pageEl = document.createElement('span')
    pageEl.className = PAGE_CLASSES.tocPage
    pageEl.textContent = block.pageLabel ?? (block.page != null ? String(block.page) : '')
    row.append(titleEl, leader, pageEl)
    return row
  }

  if (block.type === 'quote') {
    const bq = document.createElement('blockquote')
    bq.className = `${PAGE_CLASSES.blockquote} ${PAGE_CLASSES.quote}`
    const quoteLines = Array.isArray(block.lines) && block.lines.join(' ') === block.plainText
      ? block.lines
      : [block.plainText || '']
    for (const line of quoteLines) {
      const span = document.createElement('span')
      span.style.display = 'block'
      span.textContent = line
      bq.appendChild(span)
    }
    return bq
  }

  if (block.type === 'chapter-header') {
    const header = document.createElement('header')
    header.className = PAGE_CLASSES.chapterHeader

    const label = document.createElement('p')
    label.className = PAGE_CLASSES.chapterLabel
    label.textContent = `Chapter ${block.chapterNumber}`
    header.appendChild(label)

    const h1 = document.createElement('h1')
    h1.className = PAGE_CLASSES.chapterTitle
    h1.textContent = block.title
    header.appendChild(h1)

    const divider = document.createElement('div')
    divider.className = PAGE_CLASSES.chapterDivider
    divider.innerHTML = '<span class="h-px flex-1 bg-current"></span><span class="text-xs">&#10022;</span><span class="h-px flex-1 bg-current"></span>'
    header.appendChild(divider)

    return header
  }

  if (block.type === 'h2') {
    const h2 = document.createElement('h2')
    h2.className = PAGE_CLASSES.h2
    h2.textContent = block.text
    return h2
  }

  if (block.type === 'h3') {
    const h3 = document.createElement('h3')
    h3.className = block.numbered ? PAGE_CLASSES.h3Numbered : PAGE_CLASSES.h3
    h3.textContent = block.text
    return h3
  }

  if (block.type === 'scene-break') {
    const div = document.createElement('div')
    div.className = PAGE_CLASSES.sceneBreak
    div.textContent = '* * *'
    return div
  }

  if (block.type === 'title-page') {
    const wrap = document.createElement('div')
    wrap.className = PAGE_CLASSES.titlePage
    const titleEl = document.createElement('h2')
    titleEl.className = PAGE_CLASSES.titlePageTitle
    titleEl.textContent = block.title || ''
    wrap.appendChild(titleEl)
    if (block.subtitle) {
      const sub = document.createElement('p')
      sub.className = PAGE_CLASSES.titlePageSubtitle
      sub.textContent = block.subtitle
      wrap.appendChild(sub)
    }
    if (block.author) {
      const author = document.createElement('p')
      author.className = PAGE_CLASSES.titlePageAuthor
      author.textContent = block.author
      wrap.appendChild(author)
    }
    if (block.dedication) {
      const ded = document.createElement('p')
      ded.className = PAGE_CLASSES.titlePageDedication
      ded.textContent = block.dedication
      wrap.appendChild(ded)
    }
    return wrap
  }

  if (block.type === 'imprint') {
    const wrap = document.createElement('div')
    wrap.className = PAGE_CLASSES.imprint
    for (const line of block.lines || []) {
      if (!line) {
        const gap = document.createElement('div')
        gap.className = PAGE_CLASSES.imprintGap
        wrap.appendChild(gap)
      } else {
        const p = document.createElement('p')
        p.className = PAGE_CLASSES.imprintLine
        p.textContent = line
        wrap.appendChild(p)
      }
    }
    return wrap
  }

  if (block.type === 'imprint-line') {
    const p = document.createElement('p')
    p.className = PAGE_CLASSES.imprintLine
    p.textContent = block.text || ''
    return p
  }

  if (block.type === 'epigraph') {
    const bq = document.createElement('blockquote')
    bq.className = PAGE_CLASSES.epigraph
    appendRunsToElement(bq, block.runs || parseInlineRuns(block.text))
    return bq
  }

  if (block.type === 'blockquote') {
    const bq = document.createElement('blockquote')
    bq.className = PAGE_CLASSES.blockquote
    appendRunsToElement(bq, block.runs || parseInlineRuns(block.text))
    return bq
  }

  const p = document.createElement('p')
  const indentCls = block.noIndent || block.isContinuation ? PAGE_CLASSES.pNoIndent : PAGE_CLASSES.pIndent
  const dropCapCls = block.isDropCap && !block.isContinuation ? PAGE_CLASSES.pDropCap : ''
  const justifyCls = block.justify ? PAGE_CLASSES.pJustify : ''
  const justifyLastCls = block.isSplitPrefix ? PAGE_CLASSES.pJustifyLast : ''
  p.className = `${PAGE_CLASSES.pBase} ${indentCls} ${dropCapCls} ${justifyCls} ${justifyLastCls}`.trim()
  appendRunsToElement(p, block.runs || parseInlineRuns(block.text))
  return p
}

/**
 * Counts actual rendered visual lines of a DOM element using Range client rects
 * (grouping fragments on the same baseline) with computed line-height fallback.
 */
function countRenderedLines(el, fallbackLineHeightPx) {
  const style = window.getComputedStyle(el)
  const parsedLh = parseFloat(style.lineHeight)
  const lh = Number.isFinite(parsedLh) && parsedLh > 0 ? parsedLh : fallbackLineHeightPx

  const range = document.createRange()
  range.selectNodeContents(el)
  const rects = Array.from(range.getClientRects()).filter(
    (r) => r.width > 0.5 && r.height > 0.5 && r.height < lh * 1.9,
  )

  if (rects.length > 0) {
    const lineTops = []
    for (const r of rects) {
      const existing = lineTops.some((t) => Math.abs(t - r.top) <= lh * 0.45)
      if (!existing) lineTops.push(r.top)
    }
    if (lineTops.length > 0) return lineTops.length
  }

  const boxHeight = el.getBoundingClientRect().height
  return Math.max(1, Math.round(boxHeight / Math.max(1, lh)))
}

/**
 * Tokenizes plain text into word bounds `{ start, end }` so splits
 * always occur cleanly between whole words, never mid-word or mid-line.
 */
function tokenizeWords(plainText) {
  const words = []
  const regex = /\S+/g
  let match
  while ((match = regex.exec(plainText)) !== null) {
    words.push({
      start: match.index,
      end: match.index + match[0].length,
    })
  }
  return words
}

/**
 * Prepares normalized chapters with global character offsets `[globalStart, globalEnd)`
 * and inline formatting runs so position tracking survives font/resize re-pagination.
 */
function prepareChapters(content, dropCap) {
  const chapters = Array.isArray(content) ? content : []
  let offset = 0

  return chapters.map((ch) => {
    const preparedBlocks = []
    let prevWasHeadingOrBreak = true
    let sawFirstParagraph = false
    let blockIndex = -1 // auto chapter-header (below) is -1; raw blocks count from 0

    if (!ch.hideChapterBanner) {
      const titleText = ch.title || `Chapter ${ch.number || ''}`
      const len = titleText.length
      preparedBlocks.push({
        type: 'chapter-header',
        chapterId: ch.id,
        chapterNumber: ch.number ?? 1,
        title: titleText,
        plainLength: len,
        globalStart: offset,
        globalEnd: offset + len,
        blockIndex,
        sourcePages: [],
      })
      offset += len
      prevWasHeadingOrBreak = true
    }

    let rawIndex = 0
    for (const raw of ch.blocks || []) {
      const myBlockIndex = rawIndex
      rawIndex += 1
      // Cleaned-book block types (lib/book-text-cleaner.js output).
      if (raw.type === 'h1') {
        const full = String(raw.text || ch.title || '')
        const numMatch = full.match(/^chapter\s+([^\s]+)\s*/i)
        const titleText = (numMatch ? full.slice(numMatch[0].length) : full).trim() || full
        const len = Math.max(1, titleText.length)
        preparedBlocks.push({
          type: 'chapter-header',
          chapterId: ch.id,
          chapterNumber: numMatch ? numMatch[1] : (ch.number ?? 1),
          title: titleText,
          plainLength: len,
          globalStart: offset,
          globalEnd: offset + len,
          blockIndex: myBlockIndex,
          sourcePages: raw.pages || [],
        })
        offset += len
        prevWasHeadingOrBreak = true
        continue
      }

      if (raw.type === 'toc-item') {
        const titleText = String(raw.title || raw.text || '')
        const len = Math.max(1, titleText.length + 4)
        preparedBlocks.push({
          type: 'toc-item',
          title: titleText,
          page: raw.page ?? null,
          pageLabel: raw.pageLabel ?? (raw.page != null ? String(raw.page) : ''),
          plainLength: len,
          globalStart: offset,
          globalEnd: offset + len,
          blockIndex: myBlockIndex,
          sourcePages: raw.pages || [],
        })
        offset += len
        prevWasHeadingOrBreak = true
        continue
      }

      if (raw.type === 'quote') {
        const lines = (Array.isArray(raw.lines) && raw.lines.length ? raw.lines : String(raw.text || '').split('\n')).map(String)
        const plainText = lines.join(' ')
        const len = Math.max(1, plainText.length)
        preparedBlocks.push({
          type: 'quote',
          lines,
          runs: parseInlineRuns(plainText),
          plainText,
          plainLength: len,
          globalStart: offset,
          globalEnd: offset + len,
          blockIndex: myBlockIndex,
          sourcePages: raw.pages || [],
        })
        offset += len
        prevWasHeadingOrBreak = false
        continue
      }

      if (raw.type === 'scene-break') {
        preparedBlocks.push({
          type: 'scene-break',
          plainLength: 1,
          globalStart: offset,
          globalEnd: offset + 1,
        })
        offset += 1
        prevWasHeadingOrBreak = true
        continue
      }

      if (raw.type === 'h2' || raw.type === 'h3') {
        const text = String(raw.text || '')
        preparedBlocks.push({
          type: raw.type,
          text,
          plainLength: text.length,
          globalStart: offset,
          globalEnd: offset + text.length,
        })
        offset += text.length
        prevWasHeadingOrBreak = true
        continue
      }

      // ---- Front-matter / display-only block types (never split) ----
      if (raw.type === 'title-page') {
        const parts = [raw.title, raw.subtitle, raw.author, raw.dedication].filter(Boolean)
        const len = Math.max(1, parts.join(' ').length)
        preparedBlocks.push({
          type: 'title-page',
          title: String(raw.title || ''),
          subtitle: String(raw.subtitle || ''),
          author: String(raw.author || ''),
          dedication: String(raw.dedication || ''),
          plainLength: len,
          globalStart: offset,
          globalEnd: offset + len,
        })
        offset += len
        prevWasHeadingOrBreak = true
        continue
      }

      if (raw.type === 'imprint') {
        const lines = Array.isArray(raw.lines) ? raw.lines.map(String) : []
        const len = Math.max(1, lines.join(' ').length)
        preparedBlocks.push({
          type: 'imprint',
          lines,
          plainLength: len,
          globalStart: offset,
          globalEnd: offset + len,
        })
        offset += len
        prevWasHeadingOrBreak = true
        continue
      }

      if (raw.type === 'imprint-line') {
        const text = String(raw.text || '')
        preparedBlocks.push({
          type: 'imprint-line',
          text,
          plainLength: Math.max(1, text.length),
          globalStart: offset,
          globalEnd: offset + Math.max(1, text.length),
        })
        offset += Math.max(1, text.length)
        prevWasHeadingOrBreak = true
        continue
      }

      if (raw.type === 'epigraph') {
        const runs = parseInlineRuns(raw.text || '')
        const plainText = getPlainTextFromRuns(runs)
        const len = Math.max(1, plainText.length)
        preparedBlocks.push({
          type: 'epigraph',
          runs,
          plainText,
          plainLength: len,
          globalStart: offset,
          globalEnd: offset + len,
        })
        offset += len
        prevWasHeadingOrBreak = true
        continue
      }

      const runs = parseInlineRuns(raw.text || '')
      const plainText = getPlainTextFromRuns(runs)
      const len = Math.max(1, plainText.length)
      const isFirstChapterPara = raw.type === 'p' && !sawFirstParagraph
      if (raw.type === 'p') sawFirstParagraph = true

      // Body text is left-aligned (no justification rivers).
      const justify = false

      preparedBlocks.push({
        type: raw.type === 'blockquote' ? 'blockquote' : 'p',
        runs,
        plainText,
        plainLength: len,
        globalStart: offset,
        globalEnd: offset + len,
        justify,
        noIndent: Boolean(raw.noIndent) || prevWasHeadingOrBreak || (isFirstChapterPara && dropCap),
        isDropCap: Boolean(dropCap && isFirstChapterPara && !ch.hideChapterBanner),
      })
      offset += len
      prevWasHeadingOrBreak = raw.type === 'blockquote'
    }

    // Backfill anchor metadata on blocks pushed by the legacy branches:
    // blockIndex = index into the chapter's raw blocks, sourcePages from
    // the cleaner's per-block source-page list when present.
    let rawCursor = 0
    const rawList = ch.blocks || []
    for (const b of preparedBlocks) {
      if (b.blockIndex === undefined) {
        b.blockIndex = rawCursor
        b.sourcePages = rawList[rawCursor]?.pages || []
        rawCursor += 1
      } else if (b.blockIndex >= 0) {
        rawCursor = b.blockIndex + 1
      }
    }

    return {
      id: ch.id,
      number: ch.number ?? 1,
      title: ch.title || '',
      blocks: preparedBlocks,
    }
  })
}

const FRONT_MATTER_TYPES = new Set(['title-page', 'imprint', 'imprint-line', 'epigraph'])
// Display-only blocks that must never be split across pages
const ATOMIC_BLOCK_TYPES = new Set(['title-page', 'imprint', 'imprint-line', 'epigraph', 'toc-item'])

function toRoman(num) {
  const table = [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'],
    [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'],
    [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
  ]
  let n = Math.max(0, Math.floor(num))
  let out = ''
  for (const [value, sym] of table) {
    while (n >= value) {
      out += sym
      n -= value
    }
  }
  return out
}

/**
 * Assigns printed folio labels and running-head flags after pagination:
 * - Front-matter pages (title/copyright/dedication only) → lowercase roman
 *   numerals; the title page itself is unnumbered.
 * - Body pages → arabic numerals starting at 1.
 * - Running heads are hidden on front matter and chapter-opener pages.
 */
function labelPages(resultPages) {
  let roman = 0
  let arabic = 0
  for (const p of resultPages) {
    const firstType = p.blocks[0]?.type
    const isFrontMatter = p.blocks.length > 0 && p.blocks.every((b) => FRONT_MATTER_TYPES.has(b.type))
    p.hideRunningHead = isFrontMatter || firstType === 'chapter-header'
    if (isFrontMatter) {
      p.unnumbered = firstType === 'title-page'
      p.printedLabel = p.unnumbered ? '' : toRoman(++roman)
    } else {
      p.unnumbered = false
      p.printedLabel = String(++arabic)
    }
  }
}

/**
 * usePagination(content, pageWidth, pageHeight, fontSize, options)
 *
 * Splits chapter content into physical pages by rendering into an off-screen
 * hidden measuring container using the exact Tailwind classes and width/height
 * of <Page />. Runs chunked asynchronously via requestAnimationFrame so UI
 * remains fluid and skeleton loaders can display cleanly while paginating.
 */
export function usePagination(content, pageWidth, pageHeight, fontSize, options = {}) {
  const {
    containerRef = null,
    debounceMs = 120,
    dropCap = true,
    lang = 'en',
  } = options

  const [observedSize, setObservedSize] = useState({ width: 0, height: 0 })
  const [pages, setPages] = useState([])
  const [chaptersMeta, setChaptersMeta] = useState([])
  const [isPaginating, setIsPaginating] = useState(true)
  const [fontsVersion, setFontsVersion] = useState(0)

  const runIdRef = useRef(0)

  // Listen for font loading completion (e.g. Google Font Literata arriving after mount)
  useEffect(() => {
    let active = true
    const onDone = () => {
      if (active) setFontsVersion((v) => v + 1)
    }
    if (document.fonts?.ready) {
      document.fonts.ready.then(onDone).catch(() => {})
    }
    document.fonts?.addEventListener?.('loadingdone', onDone)
    return () => {
      active = false
      document.fonts?.removeEventListener?.('loadingdone', onDone)
    }
  }, [])

  // Optional internal debounced ResizeObserver if a containerRef is passed directly
  useEffect(() => {
    const el = containerRef?.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined

    let timer = null
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect) return
      clearTimeout(timer)
      timer = setTimeout(() => {
        setObservedSize({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        })
      }, debounceMs)
    })

    observer.observe(el)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [containerRef, debounceMs])

  const effectiveWidth = pageWidth > 0 ? pageWidth : observedSize.width
  const effectiveHeight = pageHeight > 0 ? pageHeight : observedSize.height

  useEffect(() => {
    if (!content || !content.length || effectiveWidth < 140 || effectiveHeight < 120) {
      setPages((prev) => (prev.length ? [] : prev))
      setChaptersMeta((prev) => (prev.length ? [] : prev))
      setIsPaginating(false)
      return undefined
    }

    const runId = ++runIdRef.current
    let cancelled = false
    let debounceTimer = null
    let rafId = null
    let hostEl = null

    setIsPaginating(true)

    const cleanupDom = () => {
      if (rafId !== null) cancelAnimationFrame(rafId)
      if (hostEl && hostEl.parentNode) {
        hostEl.parentNode.removeChild(hostEl)
      }
      hostEl = null
    }

    const startPagination = async () => {
      // Wait briefly for web fonts (never stall indefinitely if offline)
      if (document.fonts?.ready) {
        await Promise.race([
          document.fonts.ready.catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 400)),
        ])
      }
      if (cancelled || runId !== runIdRef.current) return

      // Build hidden off-screen measuring box mirroring <Page /> structure & Tailwind classes
      hostEl = document.createElement('div')
      hostEl.setAttribute('aria-hidden', 'true')
      hostEl.style.position = 'fixed'
      hostEl.style.left = '-99999px'
      hostEl.style.top = '0'
      hostEl.style.visibility = 'hidden'
      hostEl.style.pointerEvents = 'none'
      hostEl.style.zIndex = '-1'

      const pageShell = document.createElement('article')
      pageShell.className = `${PAGE_CLASSES.shell} ${PAGE_PAD.measure}`
      pageShell.setAttribute('lang', lang)
      pageShell.style.width = `${effectiveWidth}px`
      pageShell.style.height = `${effectiveHeight}px`
      pageShell.style.fontSize = `${fontSize}px`

      const headerEl = document.createElement('header')
      headerEl.className = PAGE_CLASSES.header
      headerEl.innerHTML = '<span>Book</span><span>Chapter</span>'

      const viewportEl = document.createElement('div')
      viewportEl.className = PAGE_CLASSES.viewport

      const flowEl = document.createElement('div')
      flowEl.className = PAGE_CLASSES.flow
      flowEl.style.fontSize = `${fontSize}px`
      flowEl.style.setProperty('--font-size', `${fontSize}px`)
      viewportEl.appendChild(flowEl)

      const footerEl = document.createElement('footer')
      footerEl.className = PAGE_CLASSES.footer
      footerEl.textContent = '1'

      pageShell.appendChild(headerEl)
      pageShell.appendChild(viewportEl)
      pageShell.appendChild(footerEl)
      hostEl.appendChild(pageShell)
      document.body.appendChild(hostEl)

      const maxBodyHeight = viewportEl.clientHeight
      const fallbackLh = fontSize * 1.65

      if (maxBodyHeight < 40) {
        cleanupDom()
        setIsPaginating(false)
        return
      }

      const fitsFlow = () => flowEl.getBoundingClientRect().height <= maxBodyHeight + 0.5

      const preparedChapters = prepareChapters(content, dropCap)
      const resultPages = []
      const meta = []

      // Build a flat queue of chapter states so we can yield every ~10ms on large books
      let chIdx = 0
      let blockIdx = 0
      let currentPageBlocks = []
      let activeChapter = preparedChapters[0]

      const flushPage = () => {
        if (!currentPageBlocks.length || !activeChapter) return
        const first = currentPageBlocks[0]
        const last = currentPageBlocks[currentPageBlocks.length - 1]
        resultPages.push({
          pageNumber: resultPages.length + 1,
          chapterId: activeChapter.id,
          chapterNumber: activeChapter.number,
          chapterTitle: activeChapter.title,
          blocks: currentPageBlocks,
          startOffset: first.globalStart,
          endOffset: last.globalEnd,
        })
        currentPageBlocks = []
        flowEl.textContent = ''
      }

      /**
       * If the current page ends with one or more headings and the following
       * paragraph had to move completely to the next page (e.g., to avoid a 2+1 widow),
       * carry those trailing headings onto the next page so no heading is ever stranded.
       */
      const flushPageCarryingTrailingHeadings = () => {
        const carried = []
        while (currentPageBlocks.length > 0) {
          const tail = currentPageBlocks[currentPageBlocks.length - 1]
          if (tail.type === 'h2' || tail.type === 'h3' || tail.type === 'chapter-header') {
            carried.unshift(currentPageBlocks.pop())
            if (flowEl.lastChild) flowEl.removeChild(flowEl.lastChild)
          } else {
            break
          }
        }
        if (currentPageBlocks.length === 0) {
          // Page held only headings: carrying them would leave nothing to flush
          // and loop forever. Restore and flush the heading page as-is.
          for (const h of carried) {
            currentPageBlocks.push(h)
            flowEl.appendChild(createBlockElement(h))
          }
          flushPage()
          return
        }
        flushPage()
        for (const h of carried) {
          currentPageBlocks.push(h)
          flowEl.appendChild(createBlockElement(h))
        }
      }

      const startNewChapterMeta = (ch) => {
        meta.push({
          id: ch.id,
          number: ch.number,
          title: ch.title,
          startPageIndex: resultPages.length,
        })
      }

      if (activeChapter) startNewChapterMeta(activeChapter)

      /**
       * Checks whether a heading block (plus any consecutive heading + first 2 lines
       * of the next text block) fits on the current page. Prevents stranded headings at page bottom.
       */
      const canHeadingFitWithNext = (blocks, startIdx) => {
        if (currentPageBlocks.length === 0) return true

        const tempNodes = []
        let idx = startIdx

        // Append heading chain (e.g. chapter-header -> h2 -> h3)
        while (
          idx < blocks.length &&
          (blocks[idx].type === 'chapter-header' || blocks[idx].type === 'h2' || blocks[idx].type === 'h3' || blocks[idx].type === 'scene-break')
        ) {
          const node = createBlockElement(blocks[idx])
          flowEl.appendChild(node)
          tempNodes.push(node)
          idx += 1
        }

        // Append at least the first 2 lines of the following prose/blockquote block
        if (idx < blocks.length && (blocks[idx].type === 'p' || blocks[idx].type === 'blockquote' || blocks[idx].type === 'quote')) {
          const nextBlock = blocks[idx]
          const words = tokenizeWords(nextBlock.plainText)
          if (words.length > 0) {
            const previewSlice = {
              ...nextBlock,
              runs: sliceRunsByPlainRange(nextBlock.runs, 0, words[Math.min(words.length - 1, 24)].end),
            }
            const probeEl = createBlockElement(previewSlice)
            flowEl.appendChild(probeEl)
            tempNodes.push(probeEl)

            // Narrow probe down to the minimal prefix that still renders >= 2 visual lines
            const totalProbeLines = countRenderedLines(probeEl, fallbackLh)
            if (totalProbeLines > 2) {
              let lo = 0
              let hi = Math.min(words.length - 1, 24)
              let twoLineIdx = hi
              while (lo <= hi) {
                const mid = (lo + hi) >> 1
                appendRunsToElement(probeEl, sliceRunsByPlainRange(nextBlock.runs, 0, words[mid].end))
                const lines = countRenderedLines(probeEl, fallbackLh)
                if (lines >= 2) {
                  twoLineIdx = mid
                  hi = mid - 1
                } else {
                  lo = mid + 1
                }
              }
              appendRunsToElement(probeEl, sliceRunsByPlainRange(nextBlock.runs, 0, words[twoLineIdx].end))
            }
          }
        }

        const fits = fitsFlow()
        for (const n of tempNodes) {
          flowEl.removeChild(n)
        }
        return fits
      }

      /**
       * Helper to create a fragment block spanning plain-text indices [start, end)
       */
      const makeFragment = (baseBlock, charStart, charEnd, isContinuation, isSplitPrefix) => {
        const fragRuns = sliceRunsByPlainRange(baseBlock.runs, charStart, charEnd)
        return {
          ...baseBlock,
          runs: fragRuns,
          plainText: getPlainTextFromRuns(fragRuns),
          globalStart: baseBlock.globalStart + charStart,
          globalEnd: baseBlock.globalStart + charEnd,
          isContinuation,
          isSplitPrefix,
          noIndent: baseBlock.noIndent || isContinuation,
        }
      }

      /**
       * Measures how many lines a candidate slice renders in isolation (for widow check).
       */
      const measureIsolatedLines = (fragBlock) => {
        const saved = Array.from(flowEl.childNodes)
        flowEl.textContent = ''
        const probe = createBlockElement(fragBlock)
        flowEl.appendChild(probe)
        const lines = countRenderedLines(probe, fallbackLh)
        flowEl.textContent = ''
        for (const n of saved) flowEl.appendChild(n)
        return lines
      }

      const processChunk = () => {
        if (cancelled || runId !== runIdRef.current) {
          cleanupDom()
          return
        }

        const startTime = performance.now()

        while (chIdx < preparedChapters.length) {
          const ch = preparedChapters[chIdx]
          activeChapter = ch

          if (blockIdx >= ch.blocks.length) {
            flushPage()
            chIdx += 1
            blockIdx = 0
            if (chIdx < preparedChapters.length) {
              startNewChapterMeta(preparedChapters[chIdx])
            }
            continue
          }

          const block = ch.blocks[blockIdx]

          // Heading keep-with-next guard: never strand a heading at the bottom of a page
          if (block.type === 'chapter-header' || block.type === 'h2' || block.type === 'h3') {
            if (!canHeadingFitWithNext(ch.blocks, blockIdx)) {
              flushPage()
            }
            const node = createBlockElement(block)
            flowEl.appendChild(node)
            if (fitsFlow() || currentPageBlocks.length === 0) {
              currentPageBlocks.push(block)
              blockIdx += 1
            } else {
              flowEl.removeChild(node)
              flushPage()
              const freshNode = createBlockElement(block)
              flowEl.appendChild(freshNode)
              currentPageBlocks.push(block)
              blockIdx += 1
            }
          } else if (ATOMIC_BLOCK_TYPES.has(block.type)) {
            // Front-matter / display blocks: place whole, flush page if needed
            const node = createBlockElement(block)
            flowEl.appendChild(node)
            if (fitsFlow() || currentPageBlocks.length === 0) {
              currentPageBlocks.push(block)
              blockIdx += 1
            } else {
              flowEl.removeChild(node)
              flushPage()
              const freshNode = createBlockElement(block)
              flowEl.appendChild(freshNode)
              currentPageBlocks.push(block)
              blockIdx += 1
            }
          } else if (block.type === 'scene-break') {
            // Avoid stranding a scene-break at the very bottom if followed by text that won't fit
            const node = createBlockElement(block)
            flowEl.appendChild(node)
            if (fitsFlow() || currentPageBlocks.length === 0) {
              currentPageBlocks.push(block)
              blockIdx += 1
            } else {
              flowEl.removeChild(node)
              flushPage()
            }
          } else {
            // Prose paragraph or blockquote: attempt full fit first
            const fullNode = createBlockElement(block)
            flowEl.appendChild(fullNode)

            if (fitsFlow()) {
              currentPageBlocks.push(block)
              blockIdx += 1
            } else {
              flowEl.removeChild(fullNode)

              // Split oversized paragraph across pages by word boundaries, guarding orphans & widows
              let cursorChar = 0
              let isContinuation = Boolean(block.isContinuation)
              const words = tokenizeWords(block.plainText)

              while (cursorChar < block.plainText.length) {
                const remainingWords = words.filter((w) => w.start >= cursorChar)
                if (remainingWords.length === 0) break

                // Check if all remaining text fits now (e.g. after flushing page)
                const wholeRemFrag = makeFragment(
                  block,
                  cursorChar,
                  block.plainText.length,
                  isContinuation,
                  false,
                )
                const wholeNode = createBlockElement(wholeRemFrag)
                flowEl.appendChild(wholeNode)
                if (fitsFlow()) {
                  currentPageBlocks.push(wholeRemFrag)
                  cursorChar = block.plainText.length
                  break
                }
                flowEl.removeChild(wholeNode)

                // Split at sentence boundaries first: only word indices that
                // end a sentence are candidates. Fall back to word-level
                // splits only when no sentence fits (fresh page / one very
                // long sentence) so pagination can never stall.
                const sentenceIdxs = []
                remainingWords.forEach((w, wi) => {
                  if (wi < remainingWords.length - 1 && /[.!?…]["'”’)\]]*$/.test(block.plainText.slice(w.start, w.end))) {
                    sentenceIdxs.push(wi)
                  }
                })

                const findBestIdx = (candidates) => {
                  let lo = 0
                  let hi = candidates.length - 1
                  let best = -1
                  while (lo <= hi) {
                    const mid = (lo + hi) >> 1
                    const wordIdx = candidates[mid]
                    const testFrag = makeFragment(block, cursorChar, remainingWords[wordIdx].end, isContinuation, true)
                    const testNode = createBlockElement(testFrag)
                    flowEl.appendChild(testNode)
                    const ok = fitsFlow()
                    flowEl.removeChild(testNode)
                    if (ok) {
                      best = wordIdx
                      lo = mid + 1
                    } else {
                      hi = mid - 1
                    }
                  }
                  return best
                }

                let bestIdx = sentenceIdxs.length ? findBestIdx(sentenceIdxs) : -1

                // If nothing fits on current non-empty page, flush to a fresh page and try again
                if (bestIdx < 0) {
                  if (currentPageBlocks.length > 0) {
                    if (cursorChar === 0) flushPageCarryingTrailingHeadings()
                    else flushPage()
                    continue
                  }
                  // Fresh page but no complete sentence fits: word-level fallback.
                  bestIdx = findBestIdx(remainingWords.map((_, i) => i))
                  if (bestIdx < 0) bestIdx = 0
                }

                // Measure prefix line count (orphan check: require >= 2 lines at page bottom)
                let chosenIdx = bestIdx
                let chosenFrag = makeFragment(
                  block,
                  cursorChar,
                  remainingWords[chosenIdx].end,
                  isContinuation,
                  chosenIdx < remainingWords.length - 1,
                )
                const prefixProbe = createBlockElement(chosenFrag)
                flowEl.appendChild(prefixProbe)
                let prefixLines = countRenderedLines(prefixProbe, fallbackLh)
                flowEl.removeChild(prefixProbe)

                if (prefixLines < 2 && currentPageBlocks.length > 0 && remainingWords.length > 1) {
                  // Orphan detected: move whole remaining paragraph onto next page
                  if (cursorChar === 0) flushPageCarryingTrailingHeadings()
                  else flushPage()
                  continue
                }

                // Widow check: if remainder would leave only 1 stranded line on next page,
                // pull words back onto next page until remainder >= 2 lines (while keeping prefix >= 2 lines)
                if (chosenIdx < remainingWords.length - 1) {
                  const nextStart = remainingWords[chosenIdx + 1].start
                  const remFrag = makeFragment(block, nextStart, block.plainText.length, true, false)
                  const remLines = measureIsolatedLines(remFrag)

                  if (remLines === 1 && chosenIdx > 0) {
                    let adjusted = false
                    // Binary search largest k < chosenIdx whose remainder has >= 2 lines
                    let rLo = 0
                    let rHi = chosenIdx - 1
                    let pullIdx = -1
                    while (rLo <= rHi) {
                      const mid = (rLo + rHi) >> 1
                      const candNextStart = remainingWords[mid + 1].start
                      const candRem = makeFragment(block, candNextStart, block.plainText.length, true, false)
                      if (measureIsolatedLines(candRem) >= 2) {
                        pullIdx = mid
                        rLo = mid + 1
                      } else {
                        rHi = mid - 1
                      }
                    }

                    if (pullIdx >= 0) {
                      const candPrefix = makeFragment(
                        block,
                        cursorChar,
                        remainingWords[pullIdx].end,
                        isContinuation,
                        true,
                      )
                      const candNode = createBlockElement(candPrefix)
                      flowEl.appendChild(candNode)
                      const candPrefixLines = countRenderedLines(candNode, fallbackLh)
                      flowEl.removeChild(candNode)

                      if (candPrefixLines >= 2) {
                        chosenIdx = pullIdx
                        chosenFrag = candPrefix
                        adjusted = true
                      }
                    }

                    // If splitting inevitably creates an orphan or widow and current page already has content,
                    // push the entire paragraph cleanly to the next page (carrying any trailing heading with it)
                    if (!adjusted && currentPageBlocks.length > 0) {
                      if (cursorChar === 0) flushPageCarryingTrailingHeadings()
                      else flushPage()
                      continue
                    }
                  }
                }

                const finalNode = createBlockElement(chosenFrag)
                flowEl.appendChild(finalNode)
                currentPageBlocks.push(chosenFrag)

                if (chosenIdx >= remainingWords.length - 1) {
                  cursorChar = block.plainText.length
                } else {
                  cursorChar = remainingWords[chosenIdx + 1].start
                  isContinuation = true
                  flushPage()
                }
              }

              blockIdx += 1
            }
          }

          // Yield cooperatively after ~10ms so animations and skeleton frames remain 60fps
          if (performance.now() - startTime >= 10) {
            rafId = requestAnimationFrame(processChunk)
            return
          }
        }

        // Flush final page
        flushPage()
        labelPages(resultPages)
        cleanupDom()

        if (!cancelled && runId === runIdRef.current) {
          setPages(resultPages)
          setChaptersMeta(meta)
          setIsPaginating(false)
        }
      }

      rafId = requestAnimationFrame(processChunk)
    }

    debounceTimer = setTimeout(() => {
      void startPagination()
    }, 75)

    return () => {
      cancelled = true
      clearTimeout(debounceTimer)
      cleanupDom()
    }
  }, [content, effectiveWidth, effectiveHeight, fontSize, dropCap, lang, fontsVersion])

  /**
   * Finds the page index containing `charOffset` so reading position remains
   * invariant across font size adjustments and viewport resizes.
   */
  const findPageIndexByOffset = useCallback(
    (charOffset) => {
      if (!pages.length) return 0
      const target = Math.max(0, Number(charOffset) || 0)
      for (let i = 0; i < pages.length; i += 1) {
        if (target < pages[i].endOffset) return i
      }
      return pages.length - 1
    },
    [pages],
  )

  return {
    pages,
    chaptersMeta,
    isPaginating,
    findPageIndexByOffset,
  }
}
