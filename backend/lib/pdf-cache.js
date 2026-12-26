import { getDocumentProxy } from 'unpdf'
import { downloadPdfBuffer } from './gridfs.js'
import { notFound } from './errors.js'
import { extractPageFromProxy } from './pdf-text.js'

const MAX_PROXY_CACHE = 2
const PROXY_TTL_MS = 5 * 60 * 1000
const INDEX_BATCH_SIZE = 20
// Bump when extraction order/cleaning changes: cached pages from an
// older version are re-extracted instead of being read aloud in the
// old (column-interleaved, word-merged) order forever.
export const TEXT_VERSION = 2

// Bounded L1 cache of open PDF document proxies so consecutive page turns
// never re-download the PDF binary from GridFS while background indexing runs.
const proxyCache = new Map() // key -> { pdf, totalPages, lastUsed, refs }
const inflightProxyLoads = new Map() // key -> Promise<entry>
const inflightWindows = new Map() // key -> Promise<result>
const activeIndexJobs = new Map() // key -> Promise<void>

function evictExpiredOrExcessProxies() {
  const now = Date.now()
  for (const [key, entry] of proxyCache.entries()) {
    if (entry.refs === 0 && now - entry.lastUsed > PROXY_TTL_MS) {
      proxyCache.delete(key)
      void entry.pdf.destroy?.().catch?.(() => {})
    }
  }

  while (proxyCache.size > MAX_PROXY_CACHE) {
    let oldestKey = null
    let oldestTs = Infinity
    for (const [key, entry] of proxyCache.entries()) {
      if (entry.refs === 0 && entry.lastUsed < oldestTs) {
        oldestTs = entry.lastUsed
        oldestKey = key
      }
    }
    if (!oldestKey) break
    const victim = proxyCache.get(oldestKey)
    proxyCache.delete(oldestKey)
    void victim?.pdf.destroy?.().catch?.(() => {})
  }
}

async function acquirePdfProxy(cacheKey, fileId, bufferOverride = null) {
  evictExpiredOrExcessProxies()

  const cached = proxyCache.get(cacheKey)
  if (cached) {
    cached.refs += 1
    cached.lastUsed = Date.now()
    return cached
  }

  let loadPromise = inflightProxyLoads.get(cacheKey)
  if (!loadPromise) {
    loadPromise = (async () => {
      const buffer = bufferOverride || (await downloadPdfBuffer(fileId))
      if (!buffer?.length) throw notFound('PDF file not found')
      const pdf = await getDocumentProxy(new Uint8Array(buffer))
      const entry = {
        pdf,
        totalPages: Math.max(1, Number(pdf.numPages) || 1),
        lastUsed: Date.now(),
        refs: 0,
      }
      proxyCache.set(cacheKey, entry)
      evictExpiredOrExcessProxies()
      return entry
    })().finally(() => {
      inflightProxyLoads.delete(cacheKey)
    })
    inflightProxyLoads.set(cacheKey, loadPromise)
  }

  const entry = await loadPromise
  entry.refs += 1
  entry.lastUsed = Date.now()
  return entry
}

function releasePdfProxy(entry) {
  if (!entry) return
  entry.refs = Math.max(0, entry.refs - 1)
  entry.lastUsed = Date.now()
  evictExpiredOrExcessProxies()
}

async function persistPages(PageModel, fkField, docId, extractedList) {
  if (!extractedList.length) return
  const ops = extractedList.map((item) => ({
    updateOne: {
      filter: { [fkField]: docId, page: item.page },
      update: { $set: { text: item.text, textVersion: TEXT_VERSION } },
      upsert: true,
    },
  }))
  await PageModel.bulkWrite(ops, { ordered: false })
}

function yieldEventLoop() {
  return new Promise((resolve) => setTimeout(resolve, 20))
}

/**
 * Schedules a non-blocking single-flight background extraction of all remaining
 * pages of a PDF into MongoDB so future reads hit the DB in ~5-15ms.
 */
export function scheduleBackgroundIndex({
  kind,
  doc,
  DocModel,
  PageModel,
  fkField,
  buffer = null,
  onIndexed = null,
}) {
  const cacheKey = `${kind}:${doc.id}`
  if (activeIndexJobs.has(cacheKey) || !doc.fileId) return activeIndexJobs.get(cacheKey)

  const job = (async () => {
    let proxyEntry = null
    try {
      proxyEntry = await acquirePdfProxy(cacheKey, doc.fileId.toString(), buffer)
      const totalPages = proxyEntry.totalPages

      if (!doc.pages || doc.pages !== totalPages) {
        await DocModel.updateOne({ id: doc.id }, { $set: { pages: totalPages } })
      }

      const staleText = Number(doc.textVersion) !== TEXT_VERSION
      const existingRows = staleText
        ? []
        : await PageModel.find({ [fkField]: doc.id, textVersion: TEXT_VERSION }, { page: 1 }).lean()
      const existingSet = new Set(existingRows.map((r) => r.page))

      const missing = []
      for (let p = 1; p <= totalPages; p += 1) {
        if (!existingSet.has(p)) missing.push(p)
      }

      for (let i = 0; i < missing.length; i += INDEX_BATCH_SIZE) {
        const batchNums = missing.slice(i, i + INDEX_BATCH_SIZE)
        const extracted = []
        for (const p of batchNums) {
          const res = await extractPageFromProxy(proxyEntry.pdf, p)
          extracted.push({ page: res.page, text: res.text })
        }
        await persistPages(PageModel, fkField, doc.id, extracted)
        await yieldEventLoop()
      }

      await DocModel.updateOne(
        { id: doc.id },
        { $set: { pages: totalPages, indexed: true, textVersion: TEXT_VERSION } },
      )
      if (onIndexed) {
        try { await onIndexed(doc) } catch { /* content cleaning is best-effort */ }
      }
    } catch {
      // Non-fatal: reads still work via read-through extraction on demand
    } finally {
      releasePdfProxy(proxyEntry)
      activeIndexJobs.delete(cacheKey)
    }
  })()

  activeIndexJobs.set(cacheKey, job)
  return job
}

/**
 * High-speed read-through + windowed batch loader for both Books and Commentaries.
 *
 * 1) Fast path: reads stored pages `[start .. start + count - 1]` straight from MongoDB.
 * 2) Cold miss: coalesces concurrent loads, opens the PDF once, extracts only the
 *    requested window immediately, persists to MongoDB, and triggers non-blocking
 *    background indexing of the full document.
 */
export async function getCachedPagesWindow({
  kind,
  doc,
  DocModel,
  PageModel,
  fkField,
  requestedPage = 1,
  count = 1,
}) {
  const safeCount = Math.min(20, Math.max(1, Number(count) || 1))
  const start = Math.max(1, Number(requestedPage) || 1)
  const cacheKey = `${kind}:${doc.id}`

  const isFullyIndexed = Number(doc.textVersion) === TEXT_VERSION && Boolean(doc.indexed || (kind === 'commentary' && doc.searchable && doc.pages > 0))
  const knownTotal = Number(doc.pages) || 0

  if (knownTotal > 0) {
    const clampedStart = Math.min(start, knownTotal)
    const end = Math.min(knownTotal, clampedStart + safeCount - 1)
    const rows = await PageModel.find({
      [fkField]: doc.id,
      textVersion: TEXT_VERSION,
      page: { $gte: clampedStart, $lte: end },
    })
      .sort({ page: 1 })
      .lean()

    const byPage = new Map(rows.map((r) => [r.page, r.text || '']))

    // Check whether all pages in [clampedStart..end] are satisfied
    let allPresent = true
    if (!isFullyIndexed) {
      for (let p = clampedStart; p <= end; p += 1) {
        if (!byPage.has(p)) {
          allPresent = false
          break
        }
      }
    } else if (rows.length === 0) {
      // Guard against documents marked searchable/indexed without any stored rows
      const hasAny = await PageModel.exists({ [fkField]: doc.id })
      if (!hasAny) allPresent = false
    }

    if (allPresent) {
      if (!isFullyIndexed) {
        void scheduleBackgroundIndex({ kind, doc, DocModel, PageModel, fkField })
      }
      const pages = []
      for (let p = clampedStart; p <= end; p += 1) {
        pages.push({ page: p, text: byPage.get(p) ?? '' })
      }
      return {
        title: doc.title,
        totalPages: knownTotal,
        page: clampedStart,
        text: pages[0]?.text ?? '',
        pages,
      }
    }
  }

  // Cold miss: coalesce identical concurrent window requests into one PDF extraction
  const winKey = `${cacheKey}:${start}:${safeCount}`
  let winPromise = inflightWindows.get(winKey)
  if (!winPromise) {
    winPromise = (async () => {
      let proxyEntry = null
      try {
        proxyEntry = await acquirePdfProxy(cacheKey, doc.fileId.toString())
        const totalPages = proxyEntry.totalPages
        const clampedStart = Math.min(start, totalPages)
        const end = Math.min(totalPages, clampedStart + safeCount - 1)

        // Check DB once more in case another request just populated it
        const existingRows = await PageModel.find({
          [fkField]: doc.id,
          textVersion: TEXT_VERSION,
          page: { $gte: clampedStart, $lte: end },
        })
          .sort({ page: 1 })
          .lean()
        const byPage = new Map(existingRows.map((r) => [r.page, r.text]))

        const newlyExtracted = []
        const pages = []
        for (let p = clampedStart; p <= end; p += 1) {
          if (byPage.has(p)) {
            pages.push({ page: p, text: byPage.get(p) || '' })
          } else {
            const res = await extractPageFromProxy(proxyEntry.pdf, p)
            newlyExtracted.push({ page: res.page, text: res.text })
            pages.push({ page: res.page, text: res.text })
          }
        }

        if (newlyExtracted.length > 0) {
          await persistPages(PageModel, fkField, doc.id, newlyExtracted)
        }
        if (!doc.pages || doc.pages !== totalPages) {
          await DocModel.updateOne({ id: doc.id }, { $set: { pages: totalPages } })
        }

        // Warm up the rest of the document asynchronously in the background
        void scheduleBackgroundIndex({ kind, doc, DocModel, PageModel, fkField })

        return {
          title: doc.title,
          totalPages,
          page: clampedStart,
          text: pages[0]?.text ?? '',
          pages,
        }
      } finally {
        releasePdfProxy(proxyEntry)
      }
    })().finally(() => {
      inflightWindows.delete(winKey)
    })
    inflightWindows.set(winKey, winPromise)
  }

  return winPromise
}
