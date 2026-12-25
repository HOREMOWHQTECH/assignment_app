import { Schema, model } from 'mongoose'

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, select: false },
    // Google-created accounts start without a password the user can type.
    passwordSet: { type: Boolean, default: true },
    googleId: { type: String, unique: true, sparse: true },
    role: { type: String, enum: ['member', 'leader', 'overseer', 'admin'], default: 'member' },
    // Set when a registrant selects "Overseer" but an admin has not yet
    // approved the role. While true the account behaves as a plain member.
    overseerRequested: { type: Boolean, default: false },
    // Leader is likewise admin-approved: selecting it only records a request.
    leaderRequested: { type: Boolean, default: false },
    // Bumped on password/email/role change to revoke every existing token.
    tokenVersion: { type: Number, default: 0 },
    gender: { type: String, enum: ['female', 'male', ''], default: '' },
    country: { type: String, default: '' },
    state: { type: String, default: '' },
    event: { type: String, default: '' },
    chapter: { type: String, default: '' },
    zone: { type: String, default: '' },
  },
  { timestamps: true },
)

export const User = model('User', userSchema)
