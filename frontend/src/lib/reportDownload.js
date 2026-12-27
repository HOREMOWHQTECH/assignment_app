// Clean conference report downloads (per conference + all at once).
// Pure helpers over the real /reports/summary payload: conferences
// arrive backend gender-filtered (a man never receives Women), each
// with components [{ key, label, logged, target, remaining, percent,
// unit }]. Nothing here invents a number: a component with no target
// reads "No target set", never a fake 0% met/not-met verdict.

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0)

// Prayer is logged/targeted in minutes; people read hours.
export function componentAmount(component) {
  const logged = num(component?.logged)
  const target = num(component?.target)
  if (component?.unit === 'minutes') {
    const hours = (minutes) => `${Math.round((minutes / 60) * 10) / 10}h`
    return `${hours(logged)} / ${hours(target)}`
  }
  const unit = component?.unit ? ` ${component.unit}` : ''
  return `${logged}/${target}${unit}`
}

export function componentStatus(component) {
  const target = num(component?.target)
  if (target <= 0) return { met: null, text: 'No target set' }
  const logged = num(component?.logged)
  if (logged >= target) return { met: true, text: 'Target met' }
  const remaining = Math.max(0, target - logged)
  const left =
    component?.unit === 'minutes'
      ? `${Math.round((remaining / 60) * 10) / 10}h left`
      : `${remaining} left`
  return { met: false, text: `Not yet met · ${left}` }
}

// A conference target is met only when every targeted component is
// met. Percent alone (an equal-weighted mean) could read 100 while
// rounding hides a short component, so components decide.
export function conferenceStatus(conference) {
  const targeted = (conference?.components || []).filter((c) => num(c.target) > 0)
  if (!targeted.length) return { met: null, text: 'No target set' }
  const metCount = targeted.filter((c) => num(c.logged) >= num(c.target)).length
  if (metCount === targeted.length) return { met: true, text: 'Target met' }
  return { met: false, text: `Not yet met · ${metCount}/${targeted.length} areas met` }
}

const pct = (value) =>
  value === null || value === undefined || !Number.isFinite(Number(value))
    ? '—'
    : `${Math.round(Number(value) * 10) / 10}%`

function conferenceSection(conference) {
  const status = conferenceStatus(conference)
  const rows = (conference.components || [])
    .map((component) => {
      const s = componentStatus(component)
      const width = Math.min(100, Math.max(0, num(component.percent)))
      return `<tr>
        <td>${escapeHtml(component.label)}</td>
        <td class="num">${escapeHtml(componentAmount(component))}</td>
        <td class="num">${pct(component.percent)}</td>
        <td><div class="bar"><i style="width:${width}%"></i></div></td>
        <td class="${s.met ? 'met' : 'not-met'}">${escapeHtml(s.text)}</td>
      </tr>`
    })
    .join('')
  const dates =
    conference.startDate || conference.endDate
      ? `<p class="sub">${escapeHtml(conference.startDate || '—')} to ${escapeHtml(conference.endDate || '—')}</p>`
      : ''
  return `<section>
    <div class="conf-head">
      <div><h2>${escapeHtml(conference.label)}</h2>${dates}</div>
      <div class="conf-score"><b>${pct(conference.percent)}</b>
      <span class="${status.met ? 'met' : 'not-met'}">${escapeHtml(status.text)}</span></div>
    </div>
    <table><thead><tr><th>Assignment</th><th class="num">Done / Target</th><th class="num">%</th><th></th><th>Status</th></tr></thead>
    <tbody>${rows}</tbody></table>
  </section>`
}

function reportDocument(title, date, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  body{font-family:Manrope,Arial,sans-serif;background:#fff;margin:0;padding:32px;color:#14201a}
  .sheet{max-width:760px;margin:0 auto;background:#fff;border-radius:20px;padding:40px;box-shadow:0 0 10px #ddd}
  h1{margin:0;font-size:26px} h2{margin:0;font-size:20px}
  .sub{color:#5f7268;font-size:13px;margin:4px 0 0}
  section{margin-top:28px} section:first-of-type{margin-top:20px}
  .conf-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
  .conf-score{text-align:right} .conf-score b{display:block;font-size:32px;color:#0a5c40;line-height:1}
  .conf-score span{font-size:13px;font-weight:700}
  table{width:100%;border-collapse:collapse;margin-top:12px}
  th{font-size:12px;text-align:left;color:#5f7268;padding:8px;border-bottom:1px solid #edf2ef}
  td{padding:11px 8px;border-bottom:1px solid #edf2ef;font-size:14px}
  td.num,th.num{text-align:right;white-space:nowrap;font-weight:700}
  .bar{height:8px;background:#e2e8e4;border-radius:99px;overflow:hidden;min-width:90px}
  .bar i{display:block;height:100%;background:#0a5c40;border-radius:99px}
  .met{color:#0a5c40;font-weight:700} .not-met{color:#9a6a00;font-weight:700}
  .foot{margin-top:28px;font-size:12px;color:#5f7268;text-align:center}
</style></head><body><div class="sheet">
<h1>${escapeHtml(title)}</h1>
<p class="sub">Generated ${escapeHtml(date || '')}</p>
${body}
<p class="foot">MY DIVINE ASSIGNMENT — HOREMOW Assignment Tracker</p>
</div></body></html>`
}

export function buildConferenceReportHTML(data, conference) {
  return reportDocument(
    `${conference?.label || 'Conference'} Report`,
    data?.date,
    conferenceSection(conference || {}),
  )
}

export function buildAllConferencesReportHTML(data) {
  const conferences = Array.isArray(data?.conferences) ? data.conferences : []
  const summaryRows = conferences
    .map((conference) => {
      const status = conferenceStatus(conference)
      return `<tr><td>${escapeHtml(conference.label)}</td>
        <td class="num">${pct(conference.percent)}</td>
        <td class="${status.met ? 'met' : 'not-met'}">${escapeHtml(status.text)}</td></tr>`
    })
    .join('')
  const summary = `<section><h2>All conferences at a glance</h2>
    <table><thead><tr><th>Conference</th><th class="num">%</th><th>Target</th></tr></thead>
    <tbody>${summaryRows}</tbody></table></section>`
  return reportDocument(
    'All Conferences Report',
    data?.date,
    summary + conferences.map(conferenceSection).join(''),
  )
}

export function reportFilename(conference, date = new Date()) {
  const stamp = date.toISOString().slice(0, 10)
  const slug = String(conference?.key || conference?.label || 'all-conferences')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `horemow-${slug || 'all-conferences'}-report-${stamp}.html`
}
