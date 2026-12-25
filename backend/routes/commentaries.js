import { Router } from 'express'
import { protect } from '../auth/index.js'
import { Commentary } from '../schema/Commentary.js'
import { CommentaryPage } from '../schema/CommentaryPage.js'
import { asyncHandler, badRequest, notFound } from '../lib/errors.js'
import { streamPdf } from '../lib/gridfs.js'
import { getCachedPagesWindow } from '../lib/pdf-cache.js'
import { serializeCommentary } from '../lib/serialize.js'
import { canAccessAudiences, eligibleAudiences } from '../lib/guards.js'

async function findCommentary(req, lean = false) {
  const query = Commentary.findOne({ id: req.params.id })
  const commentary = lean ? await query.lean() : await query
  if (!commentary || !canAccessAudiences(req.dbUser, commentary.audiences)) {
    throw notFound('Commentary not found')
  }
  return commentary
}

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
  asyncHandler(async (req, res) => {
    const commentaries = await Commentary.find({
      $or: [
        { audiences: { $in: eligibleAudiences(req.dbUser) } },
        { audiences: { $exists: false } },
        { audiences: [] },
      ],
    }).sort({ custom: 1, title: 1 }).lean()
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
        if (!commentary || !canAccessAudiences(req.dbUser, commentary.audiences)) return null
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
    const commentary = await findCommentary(req)
    if (!commentary.pdf || !commentary.fileId) throw notFound('This commentary has no uploaded PDF')
    const streamed = await streamPdf(commentary.fileId.toString(), req, res)
    if (!streamed) throw notFound('PDF file not found')
  }),
)

// Web-safe reading: read-through cached page extraction with windowed batching.
commentariesRouter.get(
  '/:id/pages',
  asyncHandler(async (req, res) => {
    const commentary = await findCommentary(req, true)
    if (!commentary.pdf || !commentary.fileId) throw notFound('This commentary has no uploaded PDF')
    const requested = Math.max(1, Number(req.query.page) || 1)
    const count = Math.min(20, Math.max(1, Number(req.query.count) || 1))
    const payload = await getCachedPagesWindow({
      kind: 'commentary',
      doc: commentary,
      DocModel: Commentary,
      PageModel: CommentaryPage,
      fkField: 'commentaryId',
      requestedPage: requested,
      count,
    })
    res.setHeader('Cache-Control', 'private, max-age=300')
    res.json(payload)
  }),
)

commentariesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const commentary = await findCommentary(req)
    res.json({ commentary: serializeCommentary(commentary) })
  }),
)
