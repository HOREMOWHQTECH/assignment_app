import { Router } from 'express'
import { protect } from '../auth/index.js'
import { Commentary } from '../schema/Commentary.js'
import { CommentaryPage } from '../schema/CommentaryPage.js'
import { asyncHandler, badRequest, notFound } from '../lib/errors.js'
import { downloadPdfBuffer, streamPdf } from '../lib/gridfs.js'
import { extractPdfPage } from '../lib/pdf-text.js'
import { serializeCommentary } from '../lib/serialize.js'

export const commentariesRouter = Router()
commentariesRouter.use(protect)

function snippet(text, query) {
  const source = String(text || '')
  const terms = query
    .replace(/["']/g, ' ')
    .split(/\s+/)
    .map((term) => term.trim())
    .filter((term) => term.length > 2)

  let index = -1
  for (const term of terms) {
    index = source.toLowerCase().indexOf(term.toLowerCase())
    if (index >= 0) break
  }

  if (index < 0) return source.slice(0, 220).trim()
  const start = Math.max(0, index - 90)
  const end = Math.min(source.length, index + 150)
  return `${start > 0 ? '…' : ''}${source.slice(start, end).trim()}${end < source.length ? '…' : ''}`
}

commentariesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const commentaries = await Commentary.find().sort({ custom: 1, title: 1 }).lean()
    res.json({ commentaries: commentaries.map(serializeCommentary) })
  }),
)

commentariesRouter.get(
  '/search',
  asyncHandler(async (req, res) => {
    const query = String(req.query.q || '').trim()
    if (query.length < 2) throw badRequest('Enter at least 2 characters to search')

    const pages = await CommentaryPage.find(
      { $text: { $search: query } },
      { score: { $meta: 'textScore' } },
    )
      .sort({ score: { $meta: 'textScore' } })
      .limit(40)
      .lean()

    const ids = [...new Set(pages.map((page) => page.commentaryId))]
    const commentaries = ids.length
      ? await Commentary.find({ id: { $in: ids } }).lean()
      : []
    const byId = new Map(commentaries.map((commentary) => [commentary.id, commentary]))

    const results = pages
      .map((page) => {
        const commentary = byId.get(page.commentaryId)
        if (!commentary) return null
        return {
          commentaryId: commentary.id,
          title: commentary.title,
          author: commentary.author,
          page: page.page,
          snippet: snippet(page.text, query),
        }
      })
      .filter(Boolean)

    res.json({ query, results })
  }),
)

commentariesRouter.get(
  '/:id/file',
  asyncHandler(async (req, res) => {
    const commentary = await Commentary.findOne({ id: req.params.id })
    if (!commentary) throw notFound('Commentary not found')
    if (!commentary.pdf || !commentary.fileId) throw notFound('This commentary has no uploaded PDF')
    const streamed = await streamPdf(commentary.fileId.toString(), req, res)
    if (!streamed) throw notFound('PDF file not found')
  }),
)

// Web-safe reading: prefer text extracted at upload time, fall back to on-the-fly extraction.
commentariesRouter.get(
  '/:id/pages',
  asyncHandler(async (req, res) => {
    const commentary = await Commentary.findOne({ id: req.params.id }).lean()
    if (!commentary) throw notFound('Commentary not found')
    if (!commentary.pdf || !commentary.fileId) throw notFound('This commentary has no uploaded PDF')
    const requested = Math.max(1, Number(req.query.page) || 1)
    const stored = await CommentaryPage.findOne({ commentaryId: commentary.id, page: requested }).lean()
    if (stored) {
      const totalPages = commentary.pages || (await CommentaryPage.countDocuments({ commentaryId: commentary.id }))
      return res.json({ title: commentary.title, totalPages, page: stored.page, text: stored.text })
    }
    const buffer = await downloadPdfBuffer(commentary.fileId.toString())
    if (!buffer?.length) throw notFound('PDF file not found')
    const page = await extractPdfPage(buffer, requested)
    return res.json({ title: commentary.title, ...page })
  }),
)

commentariesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const commentary = await Commentary.findOne({ id: req.params.id })
    if (!commentary) throw notFound('Commentary not found')
    res.json({ commentary: serializeCommentary(commentary) })
  }),
)
