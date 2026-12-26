// Pure KPI-row shaping for detail pages + dashboard assignment status.
// Data always comes from the real API (2027 Admin targets, backend
// gender-filtered conferences); nothing is mocked here.

// Rows for one assignment component from report conferences:
// [{ key, label, logged, target, remaining, percent, detail }].
export function componentKpiRows(conferences, componentKey, detailOf) {
  return (conferences || [])
    .map((conference) => {
      const entry = conference.components?.find((c) => c.key === componentKey)
      if (!entry) return null
      return {
        key: conference.key,
        label: conference.label,
        logged: entry.logged,
        target: entry.target,
        remaining: entry.remaining,
        percent: entry.percent,
        detail: detailOf ? detailOf(entry, conference) : '',
      }
    })
    .filter(Boolean)
}

// Dashboard assignment row status: percentage summary only.
export function assignmentStatusText(logged, percent) {
  if (!logged) return 'Not logged'
  if (percent === null || percent === undefined) return 'Logged'
  return `${Math.min(100, Math.max(0, percent))}%`
}

// Days left to a conference start date (real Admin date from the
// API). Empty when no date is known — never invented.
export function conferenceDaysLeftText(conference, now = new Date()) {
  const raw = conference?.startDate || conference?.date || conference?.startsAt
  if (!raw) return ''
  const start = new Date(`${String(raw).slice(0, 10)}T00:00:00`)
  if (Number.isNaN(start.getTime())) return ''
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.round((start - today) / 86400000)
  if (days > 1) return `${days} days left`
  if (days === 1) return '1 day left'
  if (days === 0) return 'Starts today'
  const endRaw = conference?.endDate
  if (endRaw) {
    const end = new Date(`${String(endRaw).slice(0, 10)}T00:00:00`)
    if (!Number.isNaN(end.getTime()) && today <= end) return 'Happening now'
  }
  return 'Ended'
}
