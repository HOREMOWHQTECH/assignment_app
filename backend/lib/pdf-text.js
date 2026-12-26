import { extractText, getDocumentProxy } from 'unpdf'

export async function extractPdfPages(buffer) {
  const pdf = await getDocumentProxy(new Uint8Array(buffer))
  const { totalPages, text } = await extractText(pdf, { mergePages: false })
  const pages = Array.isArray(text) ? text : [text]
  return {
    totalPages,
    pages: pages.map((page) => String(page || '').replace(/\r\n/g, '\n').trim()),
  }
}

const LIGATURE_MAP = {
  'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st',
}

function sanitizeText(text) {
  return String(text || '')
    .normalize('NFC')
    .replace(/[\uFB00-\uFB06]/g, (ch) => LIGATURE_MAP[ch] || '')
    // Private-use glyphs from custom font encodings cannot be rendered — drop them
    .replace(/[\uE000-\uF8FF]/g, '')
    .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
}

function normalizeText(text) {
  return sanitizeText(text)
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
}

function normalizeItems(items) {
  return (items || [])
    .filter((item) => (item?.str || '').trim() || item?.hasEOL)
    .map((item) => {
      const tr = item.transform || [1, 0, 0, 1, 0, 0]
      const h = Math.abs(Number(item.height) || Number(tr[3]) || Number(tr[0]) || 10)
      return {
        str: sanitizeText(item.str).replace(/\u00a0/g, ' '),
        x: Number(tr[4]) || 0,
        y: Number(tr[5]) || 0,
        // Real advance width in user-space units. Estimating it from
        // character count merged/split words, which the audio reader
        // then pronounced wrong.
        w: Math.max(0, Number(item.width) || 0),
        h,
        hasEOL: Boolean(item.hasEOL),
      }
    })
    .filter((item) => item.str.trim())
}

function renderColumn(sorted) {
  const lines = []
  for (const item of sorted) {
    let line = lines.find((l) => Math.abs(l.y - item.y) <= Math.max(2, (l.h || 10) * 0.45))
    if (!line) {
      line = { y: item.y, h: item.h, parts: [] }
      lines.push(line)
    }
    line.parts.push(item)
    line.y = (line.y + item.y) / 2
    line.h = Math.max(line.h, item.h)
  }
  lines.sort((a, b) => b.y - a.y)

  const rendered = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    line.parts.sort((a, b) => a.x - b.x)
    let text = ''
    let lastEnd = null
    for (const part of line.parts) {
      if (!part.str) continue
      if (lastEnd !== null && !/\s$/.test(text) && !/^\s/.test(part.str)) {
        const gap = part.x - lastEnd
        if (gap > Math.max(1.5, line.h * 0.18)) text += ' '
      }
      text += part.str
      lastEnd = part.x + (part.w || part.str.length * line.h * 0.45)
    }
    text = text.replace(/\s+/g, ' ').trim()
    if (!text) continue

    const prev = rendered[rendered.length - 1]
    if (prev) {
      const gap = prev.y - line.y
      const paraGap = Math.max(prev.h, line.h) * 1.65
      const indent = line.parts[0]?.x - (prev.firstX ?? line.parts[0]?.x)
      const prevEnded = /[.!?:;]"?$/.test(prev.text)
      const shortPrev = prev.text.length < 60
      const newParagraph = gap > paraGap || (indent > line.h * 1.2 && prevEnded) || (shortPrev && gap > paraGap * 0.9)
      if (newParagraph) rendered.push({ type: 'break' })
    }
    rendered.push({ type: 'line', text, y: line.y, h: line.h, firstX: line.parts[0]?.x ?? 0 })
  }

  // Join wrapped lines into paragraphs while preserving clear line breaks.
  let out = ''
  for (let i = 0; i < rendered.length; i++) {
    const cur = rendered[i]
    if (cur.type === 'break') { out += '\n\n'; continue }
    if (!out) { out = cur.text; continue }
    if (out.endsWith('\n\n')) { out += cur.text; continue }
    const prev = rendered.slice(0, i).reverse().find((r) => r.type === 'line')
    const prevText = prev?.text || ''
    // A word hyphen-split across lines rejoins before any hard-break
    // rule can leave "salva-\ntion" for the audio reader.
    if (/[a-z]-$/.test(prevText) && /^[a-z]/.test(cur.text)) {
      out = out.slice(0, -1) + cur.text
      continue
    }
    const hardBreak =
      /[.!?:]"?$/.test(prevText) && (cur.text.length < 70 || /^(chapter|part|section|\d+[\).\s]|[ivxlcdm]+[\).\s]|[-•*])/i.test(cur.text)) ||
      /^(chapter|part|section|\d+[\).\s]|[ivxlcdm]+[\).\s]|[-•*])/i.test(cur.text) ||
      prevText.length < 45
    if (hardBreak) out += '\n' + cur.text
    else if (prevText.endsWith('-')) out = out.slice(0, -1) + cur.text
    else out += ' ' + cur.text
  }
  return out
}

const byReadingOrder = (a, b) => (Math.abs(a.y - b.y) > 2 ? b.y - a.y : a.x - b.x)

// Reading order for one page. Two-column pages read down the left
// column, then down the right; sorting all lines by y across the page
// interleaved the columns and made audio nonsense. A split is used
// only when a clear vertical gutter exists (few items cross it, both
// sides hold a real share of the page), so single-column pages and
// full-width headings keep their natural order.
export function layoutText(items) {
  const rows = normalizeItems(items)
  if (!rows.length) return ''
  const minX = Math.min(...rows.map((r) => r.x))
  const maxX = Math.max(...rows.map((r) => r.x + r.w))
  const mid = (minX + maxX) / 2
  const crossing = rows.filter((r) => r.x < mid - 12 && r.x + r.w > mid + 12)
  const left = rows.filter((r) => r.x + r.w <= mid + 12)
  const right = rows.filter((r) => r.x >= mid - 12 && !left.includes(r))
  const twoColumn =
    rows.length >= 12 &&
    crossing.length <= Math.max(2, rows.length * 0.08) &&
    left.length >= rows.length * 0.25 &&
    right.length >= rows.length * 0.25
  if (!twoColumn) return normalizeText(renderColumn([...rows].sort(byReadingOrder)))

  const topY = Math.max(...left.map((r) => r.y), ...right.map((r) => r.y))
  const head = crossing.filter((r) => r.y >= topY - 2)
  const headSet = new Set(head)
  const foot = crossing.filter((r) => !headSet.has(r))
  const parts = []
  if (head.length) parts.push(renderColumn([...head].sort(byReadingOrder)))
  parts.push(renderColumn([...left].sort(byReadingOrder)))
  parts.push(renderColumn([...right].sort(byReadingOrder)))
  if (foot.length) parts.push(renderColumn([...foot].sort(byReadingOrder)))
  return normalizeText(parts.filter(Boolean).join('\n\n'))
}

// Extract a single 1-based page from an already-open PDF document proxy.
export async function extractPageFromProxy(pdf, pageNumber) {
  const totalPages = pdf.numPages
  const page = Math.min(Math.max(1, Number(pageNumber) || 1), Math.max(1, totalPages))
  const pdfPage = await pdf.getPage(page)
  const content = await pdfPage.getTextContent()
  return {
    totalPages,
    page,
    text: layoutText(content.items || []),
  }
}

// Extract a single 1-based page. Uses text-item positions to preserve the original page layout.
export async function extractPdfPage(buffer, pageNumber) {
  const pdf = await getDocumentProxy(new Uint8Array(buffer))
  try {
    return await extractPageFromProxy(pdf, pageNumber)
  } finally {
    await pdf.destroy?.().catch?.(() => {})
  }
}
