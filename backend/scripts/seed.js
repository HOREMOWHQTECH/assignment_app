import { pathToFileURL } from 'node:url'
import { connectDB, disconnectDB } from '../lib/db.js'
import { CONFIG_DEFAULTS } from '../constants/defaults.js'
import { Book } from '../schema/Book.js'
import { BookProgress } from '../schema/BookProgress.js'
import { Setting } from '../schema/Setting.js'
import { User } from '../schema/User.js'

// Idempotent config seed: $setOnInsert only, so re-running the seed
// (or AUTO_SEED on deploy) creates missing config docs — including
// targets-2027 — and NEVER overwrites values an Admin customised.
export async function seedConfigDefaults(SettingModel = Setting) {
  await Promise.all(
    Object.entries(CONFIG_DEFAULTS).map(([key, value]) =>
      SettingModel.updateOne({ key }, { $setOnInsert: { value } }, { upsert: true }),
    ),
  )
}

export async function seedDatabase() {
  await connectDB()

  await Book.deleteMany({ custom: { $ne: true } })
  const realBookIds = await Book.distinct('id', { custom: true })
  await BookProgress.deleteMany({ bookId: { $nin: realBookIds } })
  // Canonical Bible books are served from constants/bible-books.js and
  // custom BibleBook docs are Admin data: neither is seeded/deleted here.
  await User.updateMany(
    { event: 'December (General) Conference' },
    { $set: { event: '' } },
  )

  await seedConfigDefaults()

  return true
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await seedDatabase()
    console.log('Seed complete: admin config is ready.')
  } catch (error) {
    console.error('Seed failed:', error)
    process.exitCode = 1
  } finally {
    await disconnectDB()
  }
}
