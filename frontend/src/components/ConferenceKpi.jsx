import { pctText } from '../lib/format.js'

export { componentKpiRows } from '../lib/conferenceKpi.js'

// Sleek per-conference KPI cards for a detail page (Books, Bible,
// Messages, Soul Winning): conference name, % chip, completed/target,
// progress bar and how many are left — the 2027 Admin milestones for
// the conferences this user may see (backend-filtered: a man never
// receives Women). The dashboard itself stays a percentage summary;
// these counts live here on the respective pages.
//
// `rows` is [{ key, label, logged, target, remaining, percent,
// detail? }] already resolved from the real API data by the page.
export function ConferenceKpiGrid({ rows, unit, ariaLabel, loading = false }) {
  if (!rows?.length) {
    return loading ? <p className="dash-empty">Loading targets…</p> : null
  }
  return (
    <section className="kpi-grid" aria-label={ariaLabel}>
      {rows.map((row) => {
        const done = row.target > 0 && row.remaining === 0
        return (
          <article key={row.key} className={`kpi-card${done ? ' done' : ''}`}>
            <span className="kpi-card-top">
              <span className="kpi-card-label">{row.label}</span>
              <strong>{pctText(row.percent)}</strong>
            </span>
            <span className="kpi-card-count">
              {row.logged}/{row.target} {unit}
            </span>
            {row.detail && <span className="kpi-card-detail">{row.detail}</span>}
            <span className="dash-track" aria-hidden="true">
              <i style={{ width: `${Math.min(100, Math.max(0, row.percent || 0))}%` }} />
            </span>
            <span className="kpi-card-left">
              {row.target <= 0
                ? 'No target set'
                : done
                  ? 'Target met'
                  : `${row.remaining} left`}
            </span>
          </article>
        )
      })}
    </section>
  )
}

