import bcrypt from 'bcryptjs'
import { connectDB, disconnectDB } from '../lib/db.js'
import { User } from '../schema/User.js'

// Mock test admin - for testing ONLY, change in production
const email = process.argv[2]?.trim().toLowerCase() || 'admin@horemow.test'
const password = process.argv[3] || 'Admin1234'
const name = process.argv[4]?.trim() || 'HOREMOW Admin'

if (password.length < 6) {
  console.error('Password must be at least 6 characters.')
  process.exit(1)
}

try {
  await connectDB()
  const passwordHash = await bcrypt.hash(password, 10)
  const user = await User.findOneAndUpdate(
    { email },
    { $set: { name, role: 'admin', passwordHash, passwordSet: true }, $setOnInsert: { email } },
    { upsert: true, new: true, runValidators: true },
  )
  console.log(`Admin ready: ${user.email} (${user._id})`)
  console.log(`Login with -> Email: ${email} | Password: ${password}`)
} catch (error) {
  console.error('Could not create admin:', error)
  process.exitCode = 1
} finally {
  await disconnectDB()
}