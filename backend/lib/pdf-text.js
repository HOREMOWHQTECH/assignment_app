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

function layoutText(items) {
  const lines = []
  const sorted = (items || [])
    .filter((item) => (item?.str || '').trim() || item?.hasEOL)
    .map((item) => {
      const tr = item.transform || [1, 0, 0, 1, 0, 0]
      return {
        str: sanitizeText(item.str).replace(/\u00a0/g, ' '),
        x: Number(tr[4]) || 0,
        y: Number(tr[5]) || 0,
        h: Math.abs(Number(tr[3]) || Number(tr[0]) || 10),
        hasEOL: Boolean(item.hasEOL),
      }
    })
    .sort((a, b) => (Math.abs(a.y - b.y) > 2 ? b.y - a.y : a.x - b.x))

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
    let lastX = null
    let lastWidth = 0
    for (const part of line.parts) {
      if (!part.str) continue
      if (lastX !== null) {
        const gap = part.x - (lastX + lastWidth)
        if (gap > Math.max(2, line.h * 0.45)) text += ' '
      }
      text += part.str
      lastX = part.x
      lastWidth = Math.max(part.str.length * (line.h * 0.45), line.h * 0.5)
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
    const next = rendered.slice(i + 1).find((r) => r.type === 'line')
    const prevText = prev?.text || ''
    const nextText = next?.text || cur.text
    const hardBreak =
      /[.!?:]"?$/.test(prevText) && (cur.text.length < 70 || /^(chapter|part|section|\d+[\).\s]|[ivxlcdm]+[\).\s]|[-•*])/i.test(cur.text)) ||
      /^(chapter|part|section|\d+[\).\s]|[ivxlcdm]+[\).\s]|[-•*])/i.test(cur.text) ||
      prevText.length < 45
    if (hardBreak) out += '\n' + cur.text
    else if (prevText.endsWith('-')) out = out.slice(0, -1) + cur.text
    else out += ' ' + cur.text
    void nextText
  }
  return normalizeText(out)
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
