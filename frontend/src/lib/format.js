// Missing target/percent renders as a dash, never an invented 0%.
export const pctText = (value) =>
  value === null || value === undefined
    ? '—'
    : `${Number.isInteger(value) ? value : Math.round(value * 10) / 10}%`

// Dashboard hero/conference percents always carry one decimal
// (20.3%, 34.0%), matching the reference design.
export const pctTextOneDecimal = (value) =>
  value === null || value === undefined || !Number.isFinite(Number(value))
    ? '—'
    : `${(Math.round(Number(value) * 10) / 10).toFixed(1)}%`

// Gold goal line in the hero. Below 50% it counts the points still
// needed; at/above 50% it reports the goal reached and the next one,
// never a negative. Empty when there is no percent.
export function goalPointsText(percent) {
  if (percent === null || percent === undefined || !Number.isFinite(Number(percent))) return ''
  const value = Number(percent)
  const points = (target) => Math.max(0.1, Math.round((target - value) * 10) / 10).toFixed(1)
  if (value < 50) return `${points(50)} points to 50% goal`
  if (value < 100) return `50% goal reached · ${points(100)} points to 100%`
  return '100% goal reached'
}

export function withSuffix(value, suffix) {
  const text = String(value || '').trim()
  if (!text) return ''
  return new RegExp(`${suffix}$`, 'i').test(text) ? text : `${text} ${suffix}`
}
