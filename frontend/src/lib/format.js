// Missing target/percent renders as a dash, never an invented 0%.
export const pctText = (value) =>
  value === null || value === undefined
    ? '—'
    : `${Number.isInteger(value) ? value : Math.round(value * 10) / 10}%`

export function withSuffix(value, suffix) {
  const text = String(value || '').trim()
  if (!text) return ''
  return new RegExp(`${suffix}$`, 'i').test(text) ? text : `${text} ${suffix}`
}
