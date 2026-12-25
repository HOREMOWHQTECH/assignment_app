/**
 * Inline markup parser for real book content.
 * Supports **bold** (<strong>) and *italic* (<em>) without raw HTML injection,
 * enabling safe character-offset tracking and lossless page-boundary splitting.
 */

export function parseInlineRuns(input = '') {
  const text = String(input)
  if (!text) return []

  const runs = []
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*)/g
  let lastIndex = 0
  let match

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      runs.push({ text: text.slice(lastIndex, match.index), bold: false, italic: false })
    }
    const token = match[0]
    if (token.startsWith('**') && token.endsWith('**')) {
      runs.push({ text: token.slice(2, -2), bold: true, italic: false })
    } else if (token.startsWith('*') && token.endsWith('*')) {
      runs.push({ text: token.slice(1, -1), bold: false, italic: true })
    }
    lastIndex = tokenRegex.lastIndex
  }

  if (lastIndex < text.length) {
    runs.push({ text: text.slice(lastIndex), bold: false, italic: false })
  }

  return runs
}

export function getPlainTextFromRuns(runs = []) {
  return runs.map((r) => r.text).join('')
}

/**
 * Slices inline formatting runs by plain-text character bounds [start, end)
 * so bold/italic spans remain intact when a long paragraph splits across pages.
 */
export function sliceRunsByPlainRange(runs = [], start = 0, end = Infinity) {
  const sliced = []
  let cursor = 0

  for (const run of runs) {
    const len = run.text.length
    const runStart = cursor
    const runEnd = cursor + len
    cursor = runEnd

    if (runEnd <= start || runStart >= end) continue

    const localStart = Math.max(0, start - runStart)
    const localEnd = Math.min(len, end - runStart)
    const text = run.text.slice(localStart, localEnd)
    if (text) {
      sliced.push({ ...run, text })
    }
  }

  return sliced
}

/**
 * Sanitizes text produced by PDF/text extraction before it reaches the page:
 * - NFC normalization
 * - Ligature codepoints (U+FB00–FB06) → plain letters
 * - Private-use glyphs (U+E000–U+F8FF) that fonts cannot render → dropped
 * - Soft hyphens, zero-width characters, BOM
 * - Collapses repeated whitespace while preserving paragraph breaks
 */
export function sanitizeBookText(input = '') {
  let text = String(input || '')
  if (!text) return ''

  text = text.normalize('NFC')

  // Compatibility ligatures → ASCII letters
  text = text.replace(/[\uFB00-\uFB06]/g, (ch) => {
    switch (ch) {
      case 'ﬀ': return 'ff'
      case 'ﬁ': return 'fi'
      case 'ﬂ': return 'fl'
      case 'ﬃ': return 'ffi'
      case 'ﬄ': return 'ffl'
      case 'ﬅ': return 'st'
      case 'ﬆ': return 'st'
      default: return ''
    }
  })

  // Private-use area glyphs (custom font encodings, e.g. broken "Th" ligature)
  // have no Unicode meaning — drop them so they can never render as tofu.
  text = text.replace(/[\uE000-\uF8FF]/g, '')

  // Zero-width / invisible formatting characters and soft hyphens
  text = text.replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')

  // Normalize exotic spaces to a plain space
  text = text.replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ')

  // Collapse horizontal whitespace; keep paragraph structure
  text = text.replace(/[ \t]+/g, ' ')
  text = text.replace(/ *\n */g, '\n')
  text = text.replace(/\n{3,}/g, '\n\n')

  return text.trim()
}

/**
 * Repairs common word splits introduced by PDF text extraction, where a
 * justification gap inside a single word was mistaken for a space
 * (e.g. "Copy right" → "Copyright"). Conservative: only rejoins when the
 * concatenation forms a known compound word.
 */
const SPLIT_WORD_REPAIRS = new Set([
  'copyright', 'workbook', 'handbook', 'textbook', 'notebook', 'guidebook',
  'yearbook', 'paperback', 'hardcover', 'bookstore', 'bookseller',
  'nevertheless', 'notwithstanding',
])

function repairSplitWords(text) {
  return text.replace(/\b([A-Za-z]{2,})\s+([a-z]{2,})\b/g, (match, left, right) => {
    const joined = `${left}${right}`.toLowerCase()
    if (SPLIT_WORD_REPAIRS.has(joined)) {
      return left.charAt(0).toUpperCase() + left.slice(1).toLowerCase() + right
    }
    return match
  })
}

/**
 * Scripture reference detection.
 *
 * Matches citations like "John 3:16", "1 Cor. 13:4-7", "Ps 23:1", "Gen 1:1-3, 6"
 * using canonical book names plus common abbreviations. Requires a book name
 * AND a chapter:verse pair so times ("3:16") and chapter mentions ("John 3")
 * never match.
 */
const SCRIPTURE_BOOK_RE = String.raw`(?:(?:1|2|3)\s*(?:Samuel|Sam|Kings|Kgs|Kg|Chronicles|Chr|Corinthians|Cor|Thessalonians|Thess|Timothy|Tim|Peter|Pet|John|Jn)|Genesis|Gen|Exodus|Exod|Ex|Leviticus|Lev|Numbers|Num|Deuteronomy|Deut|Joshua|Josh|Judges|Judg|Ruth|Ezra|Nehemiah|Neh|Esther|Esth|Job|Psalms|Psalm|Psa|Ps|Proverbs|Prov|Ecclesiastes|Eccl|Song(?:\s+of\s+Solomon)?|Isaiah|Isa|Jeremiah|Jer|Lamentations|Lam|Ezekiel|Ezek|Daniel|Dan|Hosea|Hos|Joel|Amos|Obadiah|Obad|Jonah|Jon|Micah|Mic|Nahum|Nah|Habakkuk|Hab|Zephaniah|Zeph|Haggai|Hag|Zechariah|Zech|Malachi|Mal|Matthew|Matt|Mark|Mk|Luke|Lk|John|Jn|Acts|Romans|Rom|Galatians|Gal|Ephesians|Eph|Philippians|Phil|Colossians|Col|Titus|Philemon|Phlm|Hebrews|Heb|James|Jas|Jude|Revelation|Rev)`

export const SCRIPTURE_REF_REGEX = new RegExp(
  String.raw`(?<![A-Za-z0-9])${SCRIPTURE_BOOK_RE}\.?\s+\d{1,3}:\d{1,3}(?!\d)(?:\s*[-–]\s*\d{1,3}(?!\d))?(?:\s*,\s*\d{1,3}(?::\d{1,3}(?!\d))?(?:\s*[-–]\s*\d{1,3}(?!\d))?)*`,
  'g',
)

/** Returns unique scripture references found in a text (max 6 per call). */
export function findScriptureRefs(text = '') {
  const source = String(text || '')
  if (!source) return []
  const found = new Set()
  SCRIPTURE_REF_REGEX.lastIndex = 0
  let match
  while ((match = SCRIPTURE_REF_REGEX.exec(source)) !== null) {
    const ref = match[0].replace(/\s+/g, ' ').trim()
    if (ref) found.add(ref)
    if (found.size >= 6) break
  }
  return [...found]
}

/**
 * Removes running heads — the book title repeated at the top of every PDF
 * page — from the first few lines of extracted text. Heads may appear alone
 * on a line or glued to the start of a body line ("Title body text…"), and
 * may repeat twice when two facing pages' headers merge.
 */
function stripRunningHeads(text, heads) {
  const normalized = (heads || [])
    .map((h) => String(h || '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[\s.,:;\-–—]+$/, ''))
    .filter((h) => h.length >= 4)
  if (!normalized.length) return text
  const sorted = [...normalized].sort((a, b) => b.length - a.length)

  const lines = text.split('\n')
  const limit = Math.min(lines.length, 6)
  for (let i = 0; i < limit; i += 1) {
    let rest = lines[i]
    for (let guard = 0; guard < 4; guard += 1) {
      const lower = rest.trimStart().toLowerCase()
      const head = sorted.find((h) => lower.startsWith(h))
      if (!head) break
      rest = rest.trimStart().slice(head.length).replace(/^[\s\-–—:;,.]+/, '')
    }
    lines[i] = rest
  }
  return lines.join('\n')
}

/**
 * Removes the book's own printed page number from extracted page text. PDF
 * extraction picks up the folio printed at the top/bottom of each page; left
 * in the text it gets classified into whatever block it lands in (a trailing
 * verse quote makes it render italic). The reader renders its own folio, so
 * the extracted one is always dropped.
 */
function stripPrintedFolio(text) {
  const lines = String(text || '').split('\n')
  while (lines.length && /^\s*\d{1,4}\s*$/.test(lines[lines.length - 1])) lines.pop()
  while (lines.length && /^\s*\d{1,4}\s*$/.test(lines[0])) lines.shift()
  const lastIdx = lines.length - 1
  if (lastIdx >= 0) {
    // Glued form: "...end of sentence. 52" — digits after sentence punctuation
    lines[lastIdx] = lines[lastIdx].replace(/([.!?…]["'”’)\]]?)\s+\d{1,4}\s*$/, '$1')
  }
  return lines.join('\n')
}

/**
 * Converts server-extracted PDF page text into structured typographic blocks
 * so backend-streamed books share the same physical typography rules.
 * Returns a chapter-like object with a `kind` describing the page role:
 * 'title' | 'copyright' | 'dedication' | 'body'
 * `stripHeads` — running-head strings (e.g. the book title) to remove.
 */
export function normalizeServerPageToChapter(pageData, bookTitle = 'Book', stripHeads = []) {
  const extracted = stripPrintedFolio(
    sanitizeBookText(repairSplitWords(String(pageData?.text || '').replace(/\r\n/g, '\n'))),
  )
  const raw = stripHeads.length ? stripRunningHeads(extracted, stripHeads) : extracted
  const pageNum = Math.max(1, Number(pageData?.page) || 1)

  if (!raw) {
    return [
      {
        id: `pdf-page-${pageNum}`,
        number: pageNum,
        title: `Page ${pageNum}`,
        hideChapterBanner: true,
        kind: 'body',
        blocks: [
          {
            type: 'p',
            noIndent: true,
            text: 'This page contains no extractable text (it may be a scanned illustration or blank leaf).',
          },
        ],
      },
    ]
  }

  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean)
  const nonEmptyLineCount = lines.length

  // ---- Title page: early page, few short lines, mostly without sentence
  // punctuation (titles/subtitles/authors don't end in periods) ----
  const punctuatedLines = lines.filter((l) => /[.!?…]["'”’]?$/.test(l)).length
  const looksLikeTitlePage =
    pageNum <= 3 &&
    nonEmptyLineCount <= 9 &&
    raw.length <= 500 &&
    punctuatedLines <= Math.ceil(nonEmptyLineCount / 3) &&
    lines.every((l) => l.length <= 80) &&
    !/^(chapter|part|contents|copyright|isbn|published|printed|all rights|dedication)/i.test(lines[0] || '')

  if (looksLikeTitlePage) {
    // Heuristic split: last short ALL-CAPS or short line is the author,
    // the longest line is the title, anything between is subtitle/dedication.
    const longestIdx = lines.reduce((best, l, i) => (l.length > lines[best].length ? i : best), 0)
    const lastLine = lines[lines.length - 1]
    const hasAuthor =
      lines.length >= 3 &&
      lastLine.length <= 48 &&
      (lastLine === lastLine.toUpperCase() || /^[A-Z][a-z]+(\s+[A-Z][a-z]+){1,3}$/.test(lastLine))
    const author = hasAuthor ? lastLine : ''
    const bodyLines = hasAuthor ? lines.slice(0, -1) : lines.slice()
    const subtitle = bodyLines.filter((_, i) => i !== longestIdx).join(' — ')
    const title = bodyLines[longestIdx] || bookTitle

    return [
      {
        id: `pdf-page-${pageNum}`,
        number: pageNum,
        title: bookTitle,
        hideChapterBanner: true,
        kind: 'title',
        blocks: [
          {
            type: 'title-page',
            title,
            subtitle,
            author,
            dedication: hasAuthor ? '' : lines.slice(longestIdx + 1).join(' '),
          },
        ],
      },
    ]
  }

  // ---- Copyright / imprint page ----
  const looksLikeImprint =
    /(copyright|all rights reserved|isbn|published by|printed by|first published|edition\b|©|\(c\)\s*\d{4})/i.test(raw) &&
    nonEmptyLineCount <= 40 &&
    lines.every((l) => l.length <= 120)

  if (looksLikeImprint) {
    return [
      {
        id: `pdf-page-${pageNum}`,
        number: pageNum,
        title: 'Copyright',
        hideChapterBanner: true,
        kind: 'copyright',
        blocks: [
          {
            type: 'imprint',
            lines: lines.map((l) => l.replace(/\s+/g, ' ').trim()),
          },
        ],
      },
    ]
  }

  // ---- Dedication page ----
  const looksLikeDedication =
    pageNum <= 6 &&
    nonEmptyLineCount <= 12 &&
    raw.length <= 600 &&
    (/^dedication\b/i.test(lines[0] || '') || (/^for\b/i.test(lines[0] || '') && raw.length < 300))

  if (looksLikeDedication) {
    return [
      {
        id: `pdf-page-${pageNum}`,
        number: pageNum,
        title: 'Dedication',
        hideChapterBanner: true,
        kind: 'dedication',
        blocks: lines.map((l) => ({ type: 'epigraph', text: l })),
      },
    ]
  }

  // ---- Body page ----
  const chunks = raw.split(/\n{2,}/).map((c) => c.trim()).filter(Boolean)
  const blocks = []

  // Numbered subsections like "3.3 The Power of Prayer", "1.2.1 Deep Topic",
  // or extraction-glued "6.2.3Aman greatly beloved" are headings, not body
  // text — at least one dot is required so plain enumerations ("3. First do
  // this") and verse-style numbers stay paragraphs. When the title is glued
  // to the number with no space, it must start with a capital letter so
  // decimals/measurements ("1.2.3mm") don't become headings.
  const SUBSECTION_HEADING_RE = /^\d{1,2}(?:\.\d{1,2}){1,3}\.?(?:\s+\S|\s*[A-Z“"'(])/

  // A quotation is only a blockquote when the chunk is explicitly wrapped —
  // it must OPEN with a quote mark and CLOSE with one (optional trailing
  // punctuation). This keeps verse quotations in their own italic class
  // instead of letting them swallow neighbouring subsection headings.
  const isQuoteWrapped = (s) => {
    const t = String(s || '').trim()
    return (
      t.length > 40 &&
      t.length < 700 &&
      /^["“‘']/.test(t) &&
      /["”’'][.,;:!?)\]]*$/.test(t)
    )
  }
  const pushBodyBlock = (text) => {
    const t = String(text || '').replace(/\s*\n\s*/g, ' ').trim()
    if (!t) return
    blocks.push(isQuoteWrapped(t) ? { type: 'blockquote', text: t } : { type: 'p', text: t })
  }

  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i]
    if (/^(\*\s*\*\s*\*|—{3,}|-{3,}|\* \* \*)$/.test(chunk)) {
      blocks.push({ type: 'scene-break' })
      continue
    }

    // Whole-chunk quotations are blockquotes — headings inside quoted
    // material stay quoted, they are not the book's own subsections.
    if (isQuoteWrapped(chunk)) {
      blocks.push({ type: 'blockquote', text: chunk.replace(/\s*\n\s*/g, ' ') })
      continue
    }

    // Split chunk into lines so embedded headings survive paragraph joins
    const chunkLines = chunk.split('\n').map((l) => l.trim()).filter(Boolean)
    const headingIdx = chunkLines.findIndex(
      (l) =>
        l.length <= 72 &&
        !/[.!?]$/.test(l) &&
        (/^(chapter|part|section|book|prologue|epilogue)\b/i.test(l) ||
          SUBSECTION_HEADING_RE.test(l) ||
          (/^[A-Z0-9 ,.'’\-–—:;()]+$/.test(l) && l.length <= 48)),
    )

    if (headingIdx >= 0 && chunkLines.length > 1) {
      const before = chunkLines.slice(0, headingIdx).join(' ').trim()
      const after = chunkLines.slice(headingIdx + 1).join(' ').trim()
      pushBodyBlock(before)
      const headingText = chunkLines[headingIdx]
      blocks.push({
        type: 'h3',
        text: headingText,
        ...(SUBSECTION_HEADING_RE.test(headingText) ? { numbered: true } : {}),
      })
      pushBodyBlock(after)
      continue
    }

    const singleLine = chunkLines.length === 1
    const looksLikeHeading =
      singleLine &&
      chunk.length <= 72 &&
      !/[.!?]$/.test(chunk) &&
      (/^(chapter|part|section)\b/i.test(chunk) ||
        SUBSECTION_HEADING_RE.test(chunk) ||
        chunk === chunk.toUpperCase() ||
        (i === 0 && chunk.length < 48))

    if (looksLikeHeading) {
      if (SUBSECTION_HEADING_RE.test(chunk)) {
        blocks.push({ type: 'h3', text: chunk, numbered: true })
      } else {
        blocks.push({ type: i === 0 ? 'h2' : 'h3', text: chunk })
      }
    } else {
      pushBodyBlock(chunk)
    }
  }

  // Detect scripture citations so they render styled inline. We intentionally
  // do NOT inject fetched verse blocks — the book's own quotation is the
  // single rendering and a second (different-translation) copy would duplicate.
  for (const block of blocks) {
    const blockText = block.text || (Array.isArray(block.lines) ? block.lines.join(' ') : '')
    const refs = findScriptureRefs(blockText)
    if (refs.length) block.scriptureRefs = refs
  }

  return [
    {
      id: `pdf-page-${pageNum}`,
      number: pageNum,
      title: `${bookTitle} · p. ${pageNum}`,
      hideChapterBanner: true,
      kind: 'body',
      blocks,
    },
  ]
}

/**
 * Extracts only the book's own text from structured page blocks for the
 * audio reader — headings, paragraphs, quotes and front matter in reading
 * order. Scene breaks and chrome are skipped so TTS never reads UI text.
 */
export function blocksToSpeechText(blocks = []) {
  return blocks
    .map((b) => {
      if (b.type === 'scene-break' || b.type === 'toc-item') return ''
      const t = String(b.text || (Array.isArray(b.lines) ? b.lines.join(' ') : '')).trim()
      if (t) return t
      if (b.type === 'chapter-header') {
        return `Chapter ${b.chapterNumber || ''} ${b.title || ''}`.trim()
      }
      return ''
    })
    .filter(Boolean)
    .join(' ')
}
