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
