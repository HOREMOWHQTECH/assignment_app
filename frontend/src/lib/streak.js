// Consecutive-day streak from real logged session dates.
// Counts back from today, or from yesterday if today is not logged yet
// (the streak is still alive until the day ends).
export function dayStreak(dates, now = new Date()) {
  const days = new Set()
  for (const value of dates || []) {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) days.add(date.toDateString())
  }
  if (!days.size) return 0
  const cursor = new Date(now)
  if (!days.has(cursor.toDateString())) {
    cursor.setDate(cursor.getDate() - 1)
    if (!days.has(cursor.toDateString())) return 0
  }
  let streak = 0
  while (days.has(cursor.toDateString())) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}
