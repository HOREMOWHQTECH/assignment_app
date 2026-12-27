import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { streakFromDates, lagosDayKey } from '../../backend/lib/streak.js'

// Lagos day: 2026-12-27T00:30+01:00 is 27 Dec in Lagos (26 Dec UTC).
assert.equal(lagosDayKey('2026-12-26T23:30:00Z'), '2026-12-27')
const now = new Date('2026-12-27T09:00:00+01:00')
assert.equal(streakFromDates(['2026-12-27T01:00:00+01:00', '2026-12-26T20:00:00+01:00', '2026-12-25T20:00:00+01:00'], now), 3)
assert.equal(streakFromDates(['2026-12-26T20:00:00+01:00', '2026-12-25T20:00:00+01:00'], now), 2) // today pending, alive
assert.equal(streakFromDates(['2026-12-25T20:00:00+01:00'], now), 0) // gap yesterday
assert.equal(streakFromDates(['2027-01-01T20:00:00+01:00'], now), 0) // future never counts
assert.equal(streakFromDates([], now), 0)

const report = readFileSync(new URL('../../backend/lib/report.js', import.meta.url), 'utf8')
for (const src of ['PrayerSession', 'Message', 'FastingEntry', 'Soul', 'BookProgress', 'BibleProgress', 'Log']) {
  assert.ok(report.includes(`${src}.find`), `streak counts ${src}`)
}
const dash = readFileSync(new URL('../src/pages/Dashboard.jsx', import.meta.url), 'utf8')
assert.ok(dash.indexOf('aria-label="Challenges"') > dash.indexOf('aria-label="Assignments"'), 'challenges below main content')
assert.ok(dash.includes('useChallenges') && dash.includes('checkIn.mutate'))
const comm = readFileSync(new URL('../src/pages/CommentaryReader.jsx', import.meta.url), 'utf8')
for (const cls of ['reader-wrap', 'reader-topbar', 'reader-actions', 'reader-action-btn']) assert.ok(comm.includes(cls), cls)
assert.ok(comm.includes('focusMode={focusMode}') && comm.includes('onToggleFocusMode'))
console.log('streakChallengesCommentary: all pass')
