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
      text: text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(),
    }
  } finally {
    await pdf.destroy?.().catch?.(() => {})
  }
}
