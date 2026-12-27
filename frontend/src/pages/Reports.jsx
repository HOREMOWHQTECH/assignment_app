import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import { useReportSummary } from '../api/reports.js'
import { pctText } from '../lib/format.js'
import {
  buildAllConferencesReportHTML,
  buildConferenceReportHTML,
  componentAmount,
  componentStatus,
  conferenceStatus,
  reportFilename,
} from '../lib/reportDownload.js'

// Clean reports: one card per conference (backend gender-filtered —
// a man never receives Women), each area once with done/target, %
// and target met / not yet met. Download one conference, or all
// conferences in a single file to see every performance at once.
function saveHtml(html, filename) {
  const blob = new Blob([html], { type: 'text/html' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export default function Reports() {
  const { data, isLoading, error } = useReportSummary()

  if (error) {
    return (
      <AppShell title="Official Report">
        <main className="ui-page"><p className="form-error">{error.message}</p></main>
      </AppShell>
    )
  }
  if (isLoading || !data) {
    return (
      <AppShell title="Official Report">
        <main className="ui-page"><p className="ui-note">Loading report…</p></main>
      </AppShell>
    )
  }

  const conferences = Array.isArray(data.conferences) ? data.conferences : []

  return (
    <AppShell title="Official Report">
      <main className="ui-page report-page">
        <div className="report-top">
          <div>
            <h2 className="ui-page-title">My Report</h2>
            <p className="ui-page-sub">{data.date} · Overall {pctText(data.overall)}</p>
          </div>
          {conferences.length > 0 && (
            <button
              className="btn pri"
              type="button"
              onClick={() => saveHtml(buildAllConferencesReportHTML(data), reportFilename(null))}
            >
              <Icon name="plus" /> Download all conferences
            </button>
          )}
        </div>

        {conferences.length === 0 && (
          <section className="ui-card"><p className="ui-note">No conference targets yet.</p></section>
        )}

        {conferences.map((conference) => {
          const status = conferenceStatus(conference)
          return (
            <section className="ui-card report-conf" key={conference.key} aria-label={`${conference.label} report`}>
              <div className="report-conf-head">
                <div>
                  <h3>{conference.label}</h3>
                  {(conference.startDate || conference.endDate) && (
                    <span>{conference.startDate || '—'} to {conference.endDate || '—'}</span>
                  )}
                </div>
                <div className="report-conf-score">
                  <strong>{pctText(conference.percent)}</strong>
                  <span className={status.met ? 'report-met' : 'report-not-met'}>{status.text}</span>
                </div>
              </div>

              <span className="ui-bar" aria-hidden="true">
                <i style={{ width: `${Math.min(100, Math.max(0, Number(conference.percent) || 0))}%` }} />
              </span>

              <div className="report-areas">
                {(conference.components || []).map((component) => {
                  const s = componentStatus(component)
                  return (
                    <div className="report-area" key={component.key}>
                      <span className="report-area-name">{component.label}</span>
                      <span className="report-area-amount">{componentAmount(component)}</span>
                      <span className="report-area-pct">{pctText(component.percent)}</span>
                      <span className={s.met ? 'report-met' : 'report-not-met'}>{s.text}</span>
                    </div>
                  )
                })}
              </div>

              <button
                className="btn out report-download"
                type="button"
                onClick={() =>
                  saveHtml(buildConferenceReportHTML(data, conference), reportFilename(conference))
                }
              >
                <Icon name="plus" /> Download {conference.label} report
              </button>
            </section>
          )
        })}
      </main>
    </AppShell>
  )
}
