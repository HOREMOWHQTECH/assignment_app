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
              {row.logged}/{row.target}{unit ? ` ${unit}` : ''}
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


/**
 * Reference KPI card (Books.pdf / Tracker.pdf): ONE white card, one row
 * per conference — name + green % on top, progress bar, then
 * "x/y unit" (or range · x/y) left and "N left" / "Target met" right.
 * Rows are real API rows (backend gender-filtered).
 */
export function ConferenceKpiCard({ rows, unit, ariaLabel, loading = false }) {
  if (!rows?.length) {
    return loading ? (
      <section className="ui-card kpi-ref-card" aria-label={ariaLabel}>
        <p className="ui-note" role="status">Loading targets…</p>
      </section>
    ) : null
  }
  return (
    <section className="ui-card kpi-ref-card" aria-label={ariaLabel}>
      {rows.map((row) => {
        const done = row.target > 0 && row.remaining === 0
        const pct = Math.min(100, Math.max(0, Number(row.percent) || 0))
        return (
          <div key={row.key} className="kpi-ref-row">
            <div className="kpi-ref-top">
              <span>{row.label}</span>
              <strong>{pctText(row.percent)}</strong>
            </div>
            <span className="ui-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
            <div className="kpi-ref-foot">
              <span>
                {row.detail ? `${row.detail} · ` : ''}
                {row.logged}/{row.target}{unit ? ` ${unit}` : ''}
              </span>
              <span>
                {row.target <= 0 ? 'No target set' : done ? 'Target met' : `${row.remaining} left`}
              </span>
            </div>
          </div>
        )
      })}
    </section>
  )
}
