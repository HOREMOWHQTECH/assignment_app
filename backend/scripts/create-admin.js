import bcrypt from 'bcryptjs'
import { connectDB, disconnectDB } from '../lib/db.js'
import { User } from '../schema/User.js'
import { passwordProblem } from '../lib/guards.js'

// No default credential: email + password must be supplied explicitly.
// Usage: ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='...' npm run create-admin
//    or: node scripts/create-admin.js you@example.com '...' "Your Name"
const email = (process.argv[2] || process.env.ADMIN_EMAIL || '').trim().toLowerCase()
const password = process.argv[3] || process.env.ADMIN_PASSWORD || ''
const name = (process.argv[4] || process.env.ADMIN_NAME || 'HOREMOW Admin').trim()

if (!email || !password) {
  console.error('Supply an admin email and password (args or ADMIN_EMAIL/ADMIN_PASSWORD). No defaults exist.')
  process.exit(1)
}
const problem = passwordProblem(password)
if (problem) {
  console.error(problem)
  process.exit(1)
}

try {
  await connectDB()
  const existing = await User.findOne({ email }).select('tokenVersion').lean()
  const passwordHash = await bcrypt.hash(password, 10)
  const user = await User.findOneAndUpdate(
    { email },
    {
      $set: {
        name,
        role: 'admin',
        passwordHash,
        passwordSet: true,
        tokenVersion: (existing?.tokenVersion || 0) + 1,
      },
      $setOnInsert: { email },
    },
    { upsert: true, new: true, runValidators: true },
  )
  console.log(`Admin ready: ${user.email} (${user._id}). Password was not printed.`)
} catch (error) {
  console.error('Could not create admin:', error.message)
  process.exitCode = 1
} finally {
  await disconnectDB()
}
