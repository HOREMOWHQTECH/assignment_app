// clean-book-text.mjs
//
// Converts a book's stored extracted page text (BookPage rows) into
// structured blocks (see lib/book-text-cleaner.js) and, with --write,
// stores them on the Book document as `content` for the reader API.
//
// Usage:
//   node scripts/clean-book-text.mjs --book <bookId>            # dry run
//   node scripts/clean-book-text.mjs --book <bookId> --write    # store blocks
//   node scripts/clean-book-text.mjs --all                      # dry run: every indexed book with pages
//   node scripts/clean-book-text.mjs --book <id> --out out.json # also dump cleaned JSON
//
// Dry run is the default: it prints a report (block counts per type,
// removed folios/heads, unclassified lines, before/after samples) and
// writes nothing to the database.

import { writeFile } from 'node:fs/promises'
import { connectDB, disconnectDB } from '../lib/db.js'
import { Book } from '../schema/Book.js'
import { BookPage } from '../schema/BookPage.js'
import { cleanBookText } from '../lib/book-text-cleaner.js'

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const valueOf = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : null
}

const bookId = valueOf('--book')
const write = flag('--write')
const all = flag('--all')
const outPath = valueOf('--out')

if (!bookId && !all) {
  console.error('Usage: node scripts/clean-book-text.mjs --book <bookId> [--write] [--out file.json]')
  process.exit(2)
}

function sampleBlocks(chapters, count = 3) {
  const samples = []
  for (const ch of chapters) {
    for (const b of ch.blocks) {
      if (b.type === 'toc-item' || b.type === 'h2' || b.type === 'quote') samples.push(b)
      if (samples.length >= count) return samples
    }
  }
  return samples
}

async function processBook(book) {
  const rows = await BookPage.find({ bookId: book.id }, { page: 1, text: 1 })
    .sort({ page: 1 })
    .lean()
  if (!rows.length) {
    console.log(`\n== ${book.title} (${book.id}): no stored pages, skipped`)
    return null
  }

  const { chapters, toc, report } = cleanBookText(rows, { title: book.title })

  console.log(`\n== ${book.title} (${book.id})`)
  console.log(`pages: ${report.pages}  chapters: ${chapters.length}  toc entries: ${toc.length}`)
  console.log(`blocks per type: ${JSON.stringify(report.blocksPerType)}`)
  console.log(`removed: ${JSON.stringify(report.removed)}`)
  console.log(`unclassified lines: ${report.unclassifiedCount}`)
  for (const u of report.unclassified.slice(0, 15)) {
    console.log(`  ? p.${u.page} [${u.reason}] ${u.line.slice(0, 100)}`)
  }
  if (report.unclassified.length > 15) console.log(`  ? …and ${report.unclassified.length - 15} more`)

  console.log('samples (after cleaning):')
  for (const b of sampleBlocks(chapters)) {
    const label = b.type === 'toc-item' ? `toc-item p.${b.page ?? '?'}` : b.type
    console.log(`  [${label}] ${String(b.text || b.title || '').split('\n')[0].slice(0, 120)}`)
  }

  // One concrete before/after: the first source page that held a toc-item
  // or the first body page with a heading.
  const firstTocBlock = chapters.flatMap((c) => c.blocks).find((b) => b.type === 'toc-item')
  if (firstTocBlock) {
    const src = rows.find((r) => r.page === (firstTocBlock.pages?.[0] ?? firstTocBlock.srcPage))
    if (src) {
      console.log(`\nbefore (stored p.${src.page}, first 400 chars):`)
      console.log(src.text.split('\n').filter(Boolean).slice(0, 8).join('\n').slice(0, 400))
    }
  }

  if (outPath) {
    await writeFile(outPath, JSON.stringify({ bookId: book.id, title: book.title, chapters, toc, report }, null, 2))
    console.log(`wrote ${outPath}`)
  }

  if (write) {
    book.content = {
      version: 1,
      cleanedAt: new Date().toISOString(),
      chapters,
      toc,
      report: {
        blocksPerType: report.blocksPerType,
        removed: report.removed,
        unclassifiedCount: report.unclassifiedCount,
      },
    }
    book.markModified('content')
    await book.save()
    console.log(`stored ${chapters.length} chapters on ${book.id}`)
  } else {
    console.log('(dry run — nothing stored; add --write to store)')
  }
  return { chapters, toc, report }
}

let failed = false
try {
  await connectDB()
  if (all) {
    const ids = await BookPage.distinct('bookId')
    for (const id of ids) {
      const book = await Book.findOne({ id })
      if (book) await processBook(book)
    }
  } else {
    const book = await Book.findOne({ id: bookId })
    if (!book) throw new Error(`Book not found: ${bookId}`)
    await processBook(book)
  }
} catch (error) {
  failed = true
  console.error('clean-book-text failed:', error.message)
} finally {
  await disconnectDB()
}
if (failed) process.exitCode = 1
