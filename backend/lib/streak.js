// Day streak from real activity dates, in Africa/Lagos days (the
// users' day, not UTC — activity at 00:30 Lagos is that Lagos day).
const lagosDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function lagosDayKey(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return lagosDay.format(date) // YYYY-MM-DD
}

function shiftDayKey(key, delta) {
  const date = new Date(`${key}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + delta)
  return date.toISOString().slice(0, 10)
}

// Consecutive days ending today, or yesterday if today is not logged
// yet (streak alive until day ends). Future-dated entries never count.
export function streakFromDates(dates, now = new Date()) {
  const today = lagosDayKey(now)
  const days = new Set()
  for (const value of dates || []) {
    const key = lagosDayKey(value)
    if (key && key <= today) days.add(key)
  }
  let cursor = days.has(today) ? today : shiftDayKey(today, -1)
  let streak = 0
  while (days.has(cursor)) {
    streak += 1
    cursor = shiftDayKey(cursor, -1)
  }
  return streak
}
