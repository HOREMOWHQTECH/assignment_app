import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, resolve } from 'node:path'
import { connectDB, disconnectDB } from '../lib/db.js'
import { uploadPdf } from '../lib/gridfs.js'
import { Book } from '../schema/Book.js'

const home = homedir()

const LIBRARY = [
  {
    id: 'dake-bible-commentary',
    title: 'Dake Annotated Reference Bible',
    author: 'Finis Jennings Dake',
    audiences: ['general', 'ministries'],
    file: process.argv[2] || resolve(home, 'Desktop', 'dakes-annotated-reference-bible-1558291768-9781558291768_compress.pdf'),
  },
  {
    id: 'delightful-revelation',
    title: 'Delightful Revelation of Heaven',
    author: 'Horemow Library',
    audiences: ['general', 'ministries', 'women', 'youth'],
    file: process.argv[3] || resolve(home, 'Downloads', 'Delightful Revelation of Heaven .pdf'),
  },
]

let failed = false

try {
  await connectDB()

  for (const item of LIBRARY) {
    const existing = await Book.findOne({ id: item.id })
    if (existing?.pdf && existing.fileId) {
      console.log(`Skipping ${item.title} - already imported`)
      continue
    }

    try {
      await stat(item.file)
      const buffer = await readFile(item.file)
      const fileId = await uploadPdf(buffer, basename(item.file), { bookId: item.id, source: 'bundled-import' })

      const book = existing || new Book({ id: item.id })
      book.title = item.title
      book.author = item.author
      book.audiences = item.audiences
      book.custom = false
      book.pdf = true
      book.fileId = fileId
      await book.save()

      console.log(`Imported ${item.title} (${(buffer.length / 1024 / 1024).toFixed(1)} MB) as ${item.id}`)
    } catch (error) {
      failed = true
      console.error(`Could not import ${item.title} from ${item.file}: ${error.message}`)
    }
  }
} finally {
  await disconnectDB()
}

if (failed) process.exitCode = 1
