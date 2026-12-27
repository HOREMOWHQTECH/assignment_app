import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import { useReportSummary } from '../api/reports.js'
import { pctText } from '../lib/format.js'
import logoUrl from '../assets/horemow_logo.png'
import {
  buildAllConferencesReportPDF,
  buildConferenceReportPDF,
  componentAmount,
  componentStatus,
  conferenceStatus,
  reportFilename,
} from '../lib/reportDownload.js'

// Clean reports: one card per conference (backend gender-filtered —
// a man never receives Women), each area once with done/target, %
// and target met / not yet met. Download one conference, or all
// conferences in a single file to see every performance at once.
function savePdf(bytes, filename) {
  const blob = new Blob([bytes], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

// Decode the HOREMOW logo to raw RGB for the PDF sheet header,
// composited onto the ancient brown paper colour so no white box
// shows on the certificate. Any failure just downloads the sheet
// without the mark.
async function loadLogoRgb() {
  try {
    const img = new Image()
    img.src = logoUrl
    await img.decode()
    const size = Math.min(200, img.naturalWidth || 100)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#edd9a8'
    ctx.fillRect(0, 0, size, size)
    ctx.drawImage(img, 0, 0, size, size)
    const { data } = ctx.getImageData(0, 0, size, size)
    const rgb = new Uint8Array(size * size * 3)
    for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
      rgb[j] = data[i]
      rgb[j + 1] = data[i + 1]
      rgb[j + 2] = data[i + 2]
    }
    return { width: size, height: size, rgb }
  } catch {
    return null
  }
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
          <div className="report-title">
            <div className="logo report-logo" aria-hidden="true" />
            <div>
            <h2 className="ui-page-title">My Report</h2>
            <p className="ui-page-sub">{data.date} · Overall {pctText(data.overall)}</p>
            </div>
          </div>
          {conferences.length > 0 && (
            <button
              className="btn pri"
              type="button"
              onClick={async () => savePdf(buildAllConferencesReportPDF(data, await loadLogoRgb()), reportFilename(null, new Date(), data))}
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
                onClick={async () =>
                  savePdf(
                    buildConferenceReportPDF(data, conference, await loadLogoRgb()),
                    reportFilename(conference, new Date(), data),
                  )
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
