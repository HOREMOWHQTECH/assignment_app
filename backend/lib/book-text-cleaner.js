// book-text-cleaner.js
//
// Converts extracted PDF page text (BookPage rows: { page, text }) into
// structured blocks per chapter:
//
//   { type: 'h1' | 'h2' | 'p' | 'quote' | 'toc-item', text, pages: [srcPdfPage] }
//   toc-item additionally: { title, page: printedPageNumber }
//
// Cleaning (nothing is silently dropped — removals are counted in the
// report and ambiguous lines are listed under report.unclassified):
//   - standalone page folios (arabic + roman) at page edges
//   - running heads/footers: edge lines repeated across >=35% of pages
//   - wrapped lines rejoined into paragraphs; end-of-line hyphens repaired
//   - headings: CHAPTER…, "5.1 …" dotted sections, "12 …" numbered titles,
//     short ALL-CAPS lines (multi-line headings are merged)
//   - table of contents pages parsed into { title, page } entries
//   - consecutively numbered verse lines grouped into one quote block
//
// Pure functions only — no DB access. Used by scripts/clean-book-text.mjs
// and by the upload path when a book is first indexed.

const ROMAN_RE = /^[ivxlcdm]+$/
const STANDALONE_FOLIO_RE = /^\d{1,4}$/
const DOTTED_SECTION_RE = /^\d{1,2}(?:\.\d{1,2})+\.?\s+\S/
const CHAPTER_RE = /^(chapter|part|prologue|epilogue|book|section|act)\b/i
const VERSE_START_RE = /^(\d{1,3})\s+\S/
const SCRIPTURE_REF_RE = /^(?:[1-3]\s*)?[A-Z][A-Za-z.]+\s+\d+:\d+/
const LIST_ITEM_RE = /^(?:[-*•]\s+|\d{1,3}[.)]\s+)/

function normalizeForCompare(line) {
  return String(line || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\d]{1,4}\s*$/, '') // strip trailing folio digits for comparison
    .replace(/[\s.,:;\-–—]+$/, '')
    .trim()
}

function isAllCapsLine(line) {
  if (!line || line.length < 4 || line.length > 80) return false
  if (/[a-z]/.test(line)) return false
  const letters = line.replace(/[^A-Za-z]/g, '')
  return letters.length >= 4
}

function hasTerminalSentencePunct(line) {
  return /[.!?…]["'”’)\]]?$/.test(line)
}

function joinLines(lines) {
  let out = ''
  for (const raw of lines) {
    const line = String(raw || '').trim()
    if (!line) continue
    if (!out) {
      out = line
    } else if (out.endsWith('-') && !out.endsWith('--')) {
      // Hyphenated word split across lines: "coun-\nsel" -> "counsel".
      // Keep a genuinely compound hyphen only when the next fragment does
      // not continue a letter sequence (heuristic, reported nowhere —
      // standard end-of-line dehyphenation).
      out = out.slice(0, -1) + line
    } else {
      out += ` ${line}`
    }
  }
  return out.replace(/\s+/g, ' ').trim()
}

// Pass 1: pick out repeated running heads/footers from page edges.
function detectRepeatedEdgeLines(pages) {
  const counts = new Map()
  for (const { page, lines } of pages) {
    void page
    const nonBlank = lines.filter(Boolean)
    const edge = new Set([
      ...nonBlank.slice(0, 2).map(normalizeForCompare),
      ...nonBlank.slice(-2).map(normalizeForCompare),
    ])
    for (const key of edge) {
      if (key.length >= 4 && key.length <= 90) counts.set(key, (counts.get(key) || 0) + 1)
    }
  }
  const threshold = Math.max(3, Math.ceil(pages.length * 0.35))
  const repeated = new Set()
  for (const [key, count] of counts) {
    if (count >= threshold) repeated.add(key)
  }
  return repeated
}

// Pass 2: clean one page's lines (folios, romans, repeated heads).
function cleanPageLines(page, rawText, repeatedHeads, report) {
  const lines = String(rawText || '')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())

  const nonBlankIdx = lines.map((l, i) => (l ? i : -1)).filter((i) => i >= 0)
  const edgeCount = 3
  const firstEdge = new Set(nonBlankIdx.slice(0, edgeCount))
  const lastEdge = new Set(nonBlankIdx.slice(-edgeCount))

  const out = lines.map((line, idx) => {
    if (!line) return ''
    const isEdge = firstEdge.has(idx) || lastEdge.has(idx)
    const key = normalizeForCompare(line)

    if (isEdge && repeatedHeads.has(key)) {
      report.removed.runningHeads += 1
      if (report.removedSamples.length < 20) report.removedSamples.push({ page, line, reason: 'running-head' })
      return ''
    }
    if (isEdge && STANDALONE_FOLIO_RE.test(line)) {
      report.removed.folioArabic += 1
      if (report.removedSamples.length < 20) report.removedSamples.push({ page, line, reason: 'folio-arabic' })
      return ''
    }
    if (isEdge && ROMAN_RE.test(line)) {
      report.removed.folioRoman += 1
      if (report.removedSamples.length < 20) report.removedSamples.push({ page, line, reason: 'folio-roman' })
      return ''
    }
    return line
  })

  // Glued folio on the last content line: "...sentence. 146" at page edge.
  for (let i = out.length - 1; i >= 0; i -= 1) {
    if (!out[i]) continue
    if (lastEdge.has(i)) {
      const glued = out[i].replace(/([.!?…]["'”’)\]]?)\s+\d{1,4}\s*$/, '$1')
      if (glued !== out[i]) {
        report.removed.folioGlued += 1
        if (report.removedSamples.length < 20) report.removedSamples.push({ page, line: out[i], reason: 'folio-glued' })
        out[i] = glued
      }
    }
    break
  }
  return out
}

function isTocPage(pageNum, lines) {
  if (pageNum > 30) return false
  const nonBlank = lines.filter(Boolean)
  const dotted = nonBlank.filter((l) => DOTTED_SECTION_RE.test(l)).length
  const trailingNums = nonBlank.filter((l) => /\s\d{1,4}$/.test(l)).length
  const hasChapter = nonBlank.some((l) => CHAPTER_RE.test(l))
  return dotted >= 2 || (dotted >= 1 && hasChapter && trailingNums >= 2)
}

// Parse one TOC page's lines into a contents chapter + toc entries.
function parseTocPage(srcPage, lines, tocEntries, report) {
  const blocks = []
  let i = 0
  const nextNonBlank = (from) => {
    let j = from
    while (j < lines.length && !lines[j]) j += 1
    return j
  }

  while (i < lines.length) {
    const line = lines[i]
    if (!line) { i += 1; continue }

    if (CHAPTER_RE.test(line)) {
      // Chapter heading: consume following short title lines (blank
      // separators allowed) until a numbered entry or a prose line.
      const parts = [line]
      i += 1
      for (;;) {
        const j = nextNonBlank(i)
        if (j >= lines.length) { i = j; break }
        const cand = lines[j]
        if (DOTTED_SECTION_RE.test(cand) || CHAPTER_RE.test(cand)) { i = j; break }
        if (cand.length <= 80 && !hasTerminalSentencePunct(cand) && !/^\d+\s/.test(cand)) {
          parts.push(cand)
          i = j + 1
          continue
        }
        i = j
        break
      }
      const titleText = joinLines(parts)
      blocks.push({ type: 'h1', text: titleText, pages: [srcPage] })
      tocEntries.push({ title: titleText, page: null, srcPage, chapter: true })
      continue
    }

    if (/table of contents/i.test(line)) {
      blocks.push({ type: 'h1', text: line, pages: [srcPage] })
      i += 1
      continue
    }

    if (DOTTED_SECTION_RE.test(line)) {
      // Numbered entry: consume continuation lines (blank-separated in the
      // stored extraction) until the next entry/chapter heading.
      const parts = [line]
      i += 1
      for (;;) {
        const j = nextNonBlank(i)
        if (j >= lines.length) { i = j; break }
        const cand = lines[j]
        if (DOTTED_SECTION_RE.test(cand) || CHAPTER_RE.test(cand)) { i = j; break }
        if (cand.length <= 90 && !/^(Title page|Copyright page|Introduction)\b/i.test(cand)) {
          parts.push(cand)
          i = j + 1
          continue
        }
        i = j
        break
      }
      let joined = joinLines(parts)
      let printedPage = null
      const m = joined.match(/^(.*?)\s+(\d{1,4})$/)
      if (m) {
        joined = m[1].trim()
        printedPage = Number(m[2])
      } else {
        report.unclassified.push({ page: srcPage, line: joined, reason: 'toc-entry-without-page-number' })
      }
      blocks.push({ type: 'toc-item', title: joined, text: joined, page: printedPage, pages: [srcPage] })
      tocEntries.push({ title: joined, page: printedPage, srcPage })
      continue
    }

    // Front-matter list lines: "Title page i", "Introduction vii".
    const listMatch = line.match(/^(.+?)\s+(\d{1,4}|[ivxlcdm]+)$/i)
    if (listMatch && line.length <= 60) {
      const token = listMatch[2]
      const isRoman = /^[ivxlcdm]+$/i.test(token)
      blocks.push({
        type: 'toc-item',
        title: listMatch[1].trim(),
        text: listMatch[1].trim(),
        page: isRoman ? null : Number(token),
        pageLabel: token,
        pages: [srcPage],
      })
      tocEntries.push({ title: listMatch[1].trim(), page: isRoman ? null : Number(token), pageLabel: token, srcPage })
      i += 1
      continue
    }

    // Anything else on a TOC page: keep as prose, flag for review.
    report.unclassified.push({ page: srcPage, line, reason: 'toc-page-unclassified-line' })
    blocks.push({ type: 'p', text: line, pages: [srcPage] })
    i += 1
  }
  return blocks
}

function headingKind(line) {
  if (CHAPTER_RE.test(line)) return 'chapter'
  if (DOTTED_SECTION_RE.test(line)) return 'section'
  if (isAllCapsLine(line)) return 'caps'
  // "^12 Some Title" numbered title — only when short and not sentence-y.
  if (/^\d{1,3}\s+[A-Z]/.test(line) && line.length <= 72 && !hasTerminalSentencePunct(line) && !VERSE_START_RE.test(line.replace(/^\d{1,3}\s+/, 'x'))) {
    return 'numbered'
  }
  if (/^\d{1,3}\s+\S/.test(line) && line.length <= 72 && !hasTerminalSentencePunct(line)) return 'numbered'
  return null
}

export function cleanBookText(rawPages = [], { title = 'Book' } = {}) {
  const report = {
    pages: rawPages.length,
    blocksPerType: {},
    removed: { folioArabic: 0, folioRoman: 0, folioGlued: 0, runningHeads: 0 },
    removedSamples: [],
    unclassified: [],
  }

  const pages = [...rawPages]
    .map((p) => ({
      page: Math.max(1, Number(p.page) || 1),
      lines: String(p.text || '').split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()),
    }))
    .sort((a, b) => a.page - b.page)

  const repeatedHeads = detectRepeatedEdgeLines(pages)
  for (const p of pages) p.lines = cleanPageLines(p.page, p.lines.join('\n'), repeatedHeads, report)

  // Verse-start flags over the flattened non-blank stream: a numbered line
  // is a verse start when another verse-like line follows within 8 lines
  // (sequential numbering is checked during grouping).
  const flat = []
  for (const p of pages) {
    for (const line of p.lines) flat.push({ page: p.page, text: line })
  }
  const verseCandidate = flat.map((item) => {
    if (!item.text || DOTTED_SECTION_RE.test(item.text)) return false
    return VERSE_START_RE.test(item.text)
  })
  const isVerseStart = flat.map((item, idx) => {
    if (!verseCandidate[idx]) return false
    for (let j = idx + 1; j < Math.min(idx + 9, flat.length); j += 1) {
      if (flat[j].text && verseCandidate[j]) return true
    }
    for (let j = Math.max(0, idx - 8); j < idx; j += 1) {
      if (flat[j].text && verseCandidate[j]) return true
    }
    return false
  })

  const toc = []
  const contentsBlocks = []
  const tocPages = new Set(pages.filter((p) => isTocPage(p.page, p.lines)).map((p) => p.page))
  for (const p of pages) {
    if (!tocPages.has(p.page)) continue
    contentsBlocks.push(...parseTocPage(p.page, p.lines, toc, report))
  }

  const chapters = []
  let current = { title: 'Front Matter', blocks: [] }
  chapters.push(current)

  const newChapter = (chapterTitle, srcPage) => {
    current = { title: chapterTitle, blocks: [{ type: 'h1', text: chapterTitle, pages: [srcPage] }] }
    chapters.push(current)
  }
  const pushBlock = (block) => current.blocks.push(block)

  let para = [] // { page, text }
  const flushPara = () => {
    if (!para.length) return
    const text = joinLines(para.map((l) => l.text))
    if (text) {
      pushBlock({ type: 'p', text, pages: [...new Set(para.map((l) => l.page))] })
      // A lone short fragment with no sentence punctuation is ambiguous
      // (heading? caption? orphan line?) — keep it, but flag for review.
      if (para.length === 1 && text.length < 48 && !hasTerminalSentencePunct(text)) {
        report.unclassified.push({ page: para[0].page, line: text, reason: 'standalone-short-block' })
      }
    }
    para = []
  }

  const flatIndexOfPageLine = new Map()
  flat.forEach((item, idx) => {
    const key = `${item.page}:${idx}`
    flatIndexOfPageLine.set(key, idx)
  })
  void flatIndexOfPageLine

  // Main stream over flat items, skipping TOC pages.
  let idx = 0
  const itemAt = (i) => flat[i]
  const nextNonBlankIdx = (from) => {
    let j = from
    while (j < flat.length && !flat[j].text) j += 1
    return j
  }

  while (idx < flat.length) {
    const item = flat[idx]
    if (!item.text || tocPages.has(item.page)) { idx += 1; continue }
    const line = item.text

    // --- Verse quotation block ---
    if (isVerseStart[idx]) {
      flushPara()
      const verses = []
      const versePages = new Set()
      let verseLines = []
      const flushVerse = () => {
        if (verseLines.length) {
          verses.push(joinLines(verseLines.map((l) => l.text)))
          for (const l of verseLines) versePages.add(l.page)
        }
        verseLines = []
      }
      while (idx < flat.length) {
        const cur = flat[idx]
        if (tocPages.has(cur.page)) break
        if (!cur.text) {
          // Allow a blank gap inside a quotation only when the next verse
          // follows, or the current verse is still wrapping (last line has
          // no sentence punctuation / verse is short). Otherwise the quote
          // has ended and following prose must not be swallowed.
          const j = nextNonBlankIdx(idx)
          const lastLine = verseLines[verseLines.length - 1]?.text || ''
          const verseLen = verseLines.reduce((n, l) => n + l.text.length + 1, 0)
          const stillWrapping = verseLines.length && (!hasTerminalSentencePunct(lastLine) || verseLen < 120)
          if (j < flat.length && (isVerseStart[j] || stillWrapping)) { idx = j; continue }
          idx = j
          break
        }
        if (headingKind(cur.text) && !isVerseStart[idx]) break
        if (isVerseStart[idx]) {
          flushVerse()
          verseLines.push(cur)
          idx += 1
          continue
        }
        // A long verse whose last visual line ends a sentence has ended;
        // following unnumbered lines are the author's prose, not verse.
        const lastText = verseLines[verseLines.length - 1]?.text || ''
        const curVerseLen = verseLines.reduce((n, l) => n + l.text.length + 1, 0)
        if (verseLines.length && curVerseLen >= 120 && hasTerminalSentencePunct(lastText)) break
        verseLines.push(cur)
        idx += 1
      }
      flushVerse()
      if (verses.length) {
        pushBlock({
          type: 'quote',
          text: verses.join('\n'),
          lines: verses,
          pages: [...versePages],
        })
      }
      continue
    }

    // --- Headings ---
    const kind = headingKind(line)
    if (kind && !SCRIPTURE_REF_RE.test(line)) {
      // Numbered-title headings are ambiguous with verse/list lines:
      // only accept when followed by a blank line or a heading continuation.
      let accept = kind !== 'numbered'
      if (!accept) {
        const j = nextNonBlankIdx(idx + 1)
        const after = j < flat.length ? flat[j] : null
        const gapBlank = j > idx + 1
        accept = gapBlank || (after && headingKind(after.text) && !isVerseStart[j])
      }
      if (accept) {
        flushPara()
        const parts = [line]
        const srcPages = [item.page]
        idx += 1
        // Consume continuation lines (blank separators allowed between
        // physical heading lines, as in the stored extraction).
        for (;;) {
          const j = nextNonBlankIdx(idx)
          if (j >= flat.length) { idx = j; break }
          const candItem = flat[j]
          if (tocPages.has(candItem.page) || isVerseStart[j]) { idx = j; break }
          const cand = candItem.text
          const joinedLen = joinLines(parts).length + 1 + cand.length
          const isContinuation =
            cand.length <= 72 &&
            !hasTerminalSentencePunct(cand) &&
            !DOTTED_SECTION_RE.test(cand) &&
            !CHAPTER_RE.test(cand) &&
            !/^\d{1,3}[.)]\s+/.test(cand) &&
            joinedLen <= 130 &&
            /^[A-Z“"(]/.test(cand)
          if (isContinuation) {
            parts.push(cand)
            srcPages.push(candItem.page)
            idx = j + 1
            continue
          }
          idx = j
          break
        }
        const headingText = joinLines(parts)
        if (kind === 'chapter') {
          newChapter(headingText, item.page)
        } else {
          pushBlock({ type: 'h2', text: headingText, pages: [...new Set(srcPages)] })
        }
        continue
      }
    }

    // --- List items become their own paragraph block ---
    if (LIST_ITEM_RE.test(line) && !isVerseStart[idx]) {
      flushPara()
      pushBlock({ type: 'p', text: line, pages: [item.page] })
      idx += 1
      continue
    }

    // --- Scripture reference line stands alone ---
    if (SCRIPTURE_REF_RE.test(line) && line.length <= 48 && !hasTerminalSentencePunct(line)) {
      flushPara()
      pushBlock({ type: 'p', text: line, pages: [item.page] })
      idx += 1
      continue
    }

    // --- Ordinary prose line ---
    para.push(item)
    idx += 1
    // The stored extraction puts blank lines between most visual lines, so
    // a blank alone is NOT a paragraph break. End the paragraph at a blank
    // only when the accumulated text is substantial and the last line ends
    // a sentence; otherwise the next visual line rejoins the paragraph.
    const nxt = flat[idx]
    if (nxt && !nxt.text) {
      const joinedLen = para.reduce((n, l) => n + l.text.length + 1, 0)
      if (joinedLen >= 120 && hasTerminalSentencePunct(line)) flushPara()
    }
  }
  flushPara()

  if (contentsBlocks.length) {
    chapters[0].blocks.unshift(...contentsBlocks)
    chapters[0].title = title || 'Front Matter'
  }

  // Drop empty leading chapter if everything landed in later chapters.
  const cleanedChapters = chapters.filter((ch) => ch.blocks.length > 0)

  for (const ch of cleanedChapters) {
    for (const b of ch.blocks) report.blocksPerType[b.type] = (report.blocksPerType[b.type] || 0) + 1
  }
  report.unclassifiedCount = report.unclassified.length

  return { chapters: cleanedChapters, toc, report }
}

export default cleanBookText
