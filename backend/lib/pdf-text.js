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

function formatPageText(raw) {
  const normalized = String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  // Rebuild paragraphs: keep blank lines, join hard-wrapped lines inside paragraphs.
  const blocks = normalized.split(/\n\s*\n+/)
  return blocks
    .map((block) => {
      const lines = block
        .split('\n')
        .map((line) => line.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
      if (!lines.length) return ''

      let out = lines[0]
      for (let i = 1; i < lines.length; i++) {
        const prev = out
        const next = lines[i]
        const prevLooksBreak =
          /[.!?:;]"?$/.test(prev) ||
          prev.length < 55 ||
          /^(chapter|part|section|\d+[\).\s]|[ivxlcdm]+[\).\s]|[-•*])/i.test(prev)
        const nextLooksBreak = /^(chapter|part|section|\d+[\).\s]|[ivxlcdm]+[\).\s]|[-•*])/i.test(next)

        if (prevLooksBreak || nextLooksBreak) out += '\n' + next
        else if (prev.endsWith('-')) out = out.slice(0, -1) + next
        else out += ' ' + next
      }
      return out
    })
    .filter(Boolean)
    .join('\n\n')
    .trim()
}

// Extract a single 1-based page. This avoids converting a whole (possibly large)
// book on every page turn in the web reader.
export async function extractPdfPage(buffer, pageNumber) {
  const pdf = await getDocumentProxy(new Uint8Array(buffer))
  try {
    const totalPages = pdf.numPages
    const page = Math.min(Math.max(1, Number(pageNumber) || 1), Math.max(1, totalPages))
    const pdfPage = await pdf.getPage(page)
    const content = await pdfPage.getTextContent()
    let text = ''
    for (const item of content.items) {
      if (!item.str && !item.hasEOL) continue
      text += item.str || ''
      text += item.hasEOL ? '\n' : ' '
    }
    return {
      totalPages,
      page,
      text: formatPageText(text),
    }
  } finally {
    await pdf.destroy?.().catch?.(() => {})
  }
}
