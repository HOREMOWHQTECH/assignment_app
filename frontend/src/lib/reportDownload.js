// Clean conference report downloads (per conference + all at once).
// Pure helpers over the real /reports/summary payload: conferences
// arrive backend gender-filtered (a man never receives Women), each
// with components [{ key, label, logged, target, remaining, percent,
// unit }]. Nothing here invents a number: a component with no target
// reads "No target set", never a fake 0% met/not-met verdict.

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

// ---- PDF download (no HTML file, no extra dependency) ----
// Minimal dependency-free PDF writer: A4 pages, Helvetica, coloured
// progress bars. ASCII-only text (WinAnsi-safe), byte-accurate xref.

const pdfText = (value) =>
  String(value ?? '')
    .replace(/[–—]/g, '-')
    .replace(/·/g, '-')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')

const GREEN = '0.04 0.36 0.25'
const AMBER = '0.60 0.42 0'
const GREY = '0.37 0.45 0.41'
const TRACK = '0.89 0.91 0.89'
const RED = '0.62 0.12 0.12'
const WATERMARK = '0.90 0.93 0.90'
const PAGE_W = 595
const PAGE_H = 842
const MARGIN = 48
const RIGHT = PAGE_W - MARGIN

class PdfReport {
  // logo: optional { width, height, rgb: Uint8Array } (HOREMOW logo,
  // decoded by the page via canvas). Without it the sheet still
  // downloads cleanly, just without the mark.
  constructor(subtitle, date, logo = null, meta = {}) {
    this.meta = meta || {}
    this.pages = []
    this.ops = []
    this.logo = logo?.rgb?.length ? logo : null
    // Corporate letterhead: small centred logo, organisation name,
    // one report subtitle, generated date, then a rule. The
    // conference name appears only in that subtitle on a
    // per-conference sheet (never repeated as a section heading).
    const top = PAGE_H - 40
    if (this.logo) {
      this.ops.push(`q 38 0 0 38 ${(PAGE_W - 38) / 2} ${top - 38} cm /Im1 Do Q`)
    }
    this.watermark()
    this.centered(top - 56, 'HOLINESS REVIVAL MOVEMENT WORLDWIDE (HOREMOW)', 14.5, true)
    this.centered(top - 74, subtitle, 12.5, true, GREEN)
    this.centered(top - 90, `Generated ${date || ''}`, 9.5, false, GREY)
    // Confidential identity block: whose sheet this is, plus the
    // unique report ID and server-signed verification code bound to
    // the name, zone and numbers below (backend/lib/report.js).
    let lineY = top - 106
    this.centered(lineY, 'CONFIDENTIAL', 10.5, true, RED)
    lineY -= 15
    const identity = [
      this.meta.name ? `Name: ${this.meta.name}` : '',
      this.meta.zone ? `Zone: ${this.meta.zone}` : '',
    ].filter(Boolean).join('  |  ')
    if (identity) { this.centered(lineY, identity, 10.5, true); lineY -= 14 }
    const marks = [
      this.meta.reportId ? `Report ID: ${this.meta.reportId}` : '',
      this.meta.verificationCode ? `Verification: ${this.meta.verificationCode}` : '',
    ].filter(Boolean).join('  |  ')
    if (marks) { this.centered(lineY, marks, 9, false, GREY); lineY -= 12 }
    this.ops.push(`${GREEN} rg ${MARGIN} ${lineY} ${RIGHT - MARGIN} 1.6 re f`)
    this.ops.push(`${TRACK} rg ${MARGIN} ${lineY - 3} ${RIGHT - MARGIN} 0.8 re f`)
    this.y = lineY - 24
  }
  centered(y, value, size, bold = false, colour) {
    // Helvetica average glyph width is close enough to centre a
    // letterhead line; capitals run wider than lowercase.
    const text = String(value ?? '')
    const width = [...text].reduce(
      (sum, ch) => sum + (ch === ' ' ? 0.28 : ch === ch.toUpperCase() && /[A-Z]/.test(ch) ? 0.68 : 0.52),
      0,
    ) * size * (bold ? 1.04 : 1)
    this.text(Math.max(MARGIN, (PAGE_W - width) / 2), y, text, size, bold, colour)
  }
  watermark() {
    // Faint diagonal CONFIDENTIAL + report ID behind the content of
    // every page, so a cropped/photocopied sheet still carries its
    // unique mark.
    const label = this.meta.reportId ? `CONFIDENTIAL - ${this.meta.reportId}` : 'CONFIDENTIAL'
    const cos = 0.82
    const sin = 0.57
    this.ops.push(
      `q ${cos} ${sin} ${-sin} ${cos} 36 286 cm BT ${WATERMARK} rg /F2 33 Tf 0 0 Td (${pdfText(label)}) Tj ET Q`,
    )
    const who = [this.meta.name, this.meta.zone].filter(Boolean).join(' - ')
    if (who) {
      this.ops.push(
        `q ${cos} ${sin} ${-sin} ${cos} 104 252 cm BT ${WATERMARK} rg /F2 20 Tf 0 0 Td (${pdfText(who)}) Tj ET Q`,
      )
    }
  }
  text(x, y, value, size = 11, bold = false, colour = '0.08 0.13 0.10') {
    this.ops.push(
      `BT ${colour} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td (${pdfText(value)}) Tj ET`,
    )
  }
  bar(x, y, width, percent) {
    const filled = Math.min(100, Math.max(0, num(percent))) / 100
    this.ops.push(`${TRACK} rg ${x} ${y} ${width} 6 re f`)
    if (filled > 0) this.ops.push(`${GREEN} rg ${x} ${y} ${Math.round(width * filled)} 6 re f`)
  }
  ensure(space) {
    if (this.y - space >= MARGIN) return
    this.pages.push(this.ops)
    this.ops = []
    this.watermark()
    this.y = PAGE_H - MARGIN
  }
  conference(conference, { showLabel = true } = {}) {
    const status = conferenceStatus(conference)
    this.ensure(90)
    this.text(MARGIN, this.y, showLabel ? conference.label || 'Conference' : 'Overall progress', 17, true)
    this.text(RIGHT - 70, this.y, pct(conference.percent), 20, true, GREEN)
    this.y -= 16
    if (conference.startDate || conference.endDate) {
      this.text(MARGIN, this.y, `${conference.startDate || '-'} to ${conference.endDate || '-'}`, 10, false, GREY)
    }
    this.text(RIGHT - 170, this.y, status.text, 10, true, status.met ? GREEN : AMBER)
    this.y -= 14
    this.bar(MARGIN, this.y, RIGHT - MARGIN, conference.percent)
    this.y -= 24
    for (const component of conference.components || []) {
      this.ensure(38)
      const s = componentStatus(component)
      this.text(MARGIN, this.y, component.label, 11, true)
      this.text(230, this.y, componentAmount(component), 11)
      this.text(365, this.y, pct(component.percent), 11, true, GREEN)
      this.text(410, this.y, s.text, 9.5, true, s.met ? GREEN : AMBER)
      this.y -= 10
      this.bar(MARGIN, this.y, RIGHT - MARGIN, component.percent)
      this.y -= 22
    }
    this.y -= 10
  }
  summary(conferences) {
    this.ensure(40 + conferences.length * 20)
    this.text(MARGIN, this.y, 'All conferences at a glance', 15, true)
    this.y -= 22
    for (const conference of conferences) {
      const status = conferenceStatus(conference)
      this.text(MARGIN, this.y, conference.label, 11, true)
      this.text(365, this.y, pct(conference.percent), 11, true, GREEN)
      this.text(410, this.y, status.text, 9.5, true, status.met ? GREEN : AMBER)
      this.y -= 20
    }
    this.y -= 12
  }
  build() {
    this.ensure(30)
    this.text(MARGIN, this.y, 'MY DIVINE ASSIGNMENT - HOREMOW Assignment Tracker', 9, false, GREY)
    this.pages.push(this.ops)
    // Footer on every page: confidential mark, identity, report ID
    // and verification code, plus a microtext line repeating the ID.
    this.pages.forEach((ops, i) => {
      const footer = [
        'CONFIDENTIAL',
        this.meta.name || '',
        this.meta.zone || '',
        this.meta.reportId || '',
        this.meta.verificationCode ? `Verification ${this.meta.verificationCode}` : '',
        `Page ${i + 1} of ${this.pages.length}`,
      ].filter(Boolean).join(' | ')
      ops.push(`BT ${GREY} rg /F1 8 Tf ${MARGIN} 32 Td (${pdfText(footer)}) Tj ET`)
      if (this.meta.reportId) {
        const micro = Array(6).fill(this.meta.reportId).join('   ')
        ops.push(`BT ${TRACK} rg /F1 6 Tf ${MARGIN} 20 Td (${pdfText(micro)}) Tj ET`)
      }
    })
    const objects = []
    const add = (body) => objects.push(body)
    add('<< /Type /Catalog /Pages 2 0 R >>')
    const firstPageId = this.logo ? 6 : 5
    const pageIds = this.pages.map((_, i) => firstPageId + i * 2)
    add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`)
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')
    if (this.logo) {
      add({
        dict:
          `<< /Type /XObject /Subtype /Image /Width ${this.logo.width} /Height ${this.logo.height} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${this.logo.rgb.length} >>`,
        bytes: this.logo.rgb,
      })
    }
    const xobject = this.logo ? ' /XObject << /Im1 5 0 R >>' : ''
    this.pages.forEach((ops, i) => {
      const contentId = firstPageId + 1 + i * 2
      add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
          `/Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobject} >> /Contents ${contentId} 0 R >>`,
      )
      const stream = ops.join('\n')
      add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
    })
    const infoId = objects.length + 1
    add(
      `<< /Title (${pdfText(`Divine Assignment Report for ${this.meta.name || 'HOREMOW Member'}${this.meta.reportId ? ` - ${this.meta.reportId}` : ''}`)}) ` +
        `/Author (HOREMOW) /Subject (${pdfText([this.meta.name, this.meta.zone].filter(Boolean).join(' - '))}) ` +
        `/Keywords (${pdfText(`confidential ${this.meta.reportId || ''} ${this.meta.verificationCode || ''}`)}) >>`,
    )
    const enc = new TextEncoder()
    const chunks = []
    let length = 0
    const push = (chunk) => {
      const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk
      chunks.push(bytes)
      length += bytes.length
    }
    push('%PDF-1.4\n')
    const offsets = []
    objects.forEach((body, i) => {
      offsets.push(length)
      if (typeof body === 'string') {
        push(`${i + 1} 0 obj\n${body}\nendobj\n`)
      } else {
        push(`${i + 1} 0 obj\n${body.dict}\nstream\n`)
        push(body.bytes)
        push('\nendstream\nendobj\n')
      }
    })
    const xref = length
    let tail = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    for (const offset of offsets) tail += `${String(offset).padStart(10, '0')} 00000 n \n`
    tail += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF`
    push(tail)
    const pdf = new Uint8Array(length)
    let at = 0
    for (const chunk of chunks) {
      pdf.set(chunk, at)
      at += chunk.length
    }
    return pdf
  }
}

const conferenceYear = (conference) => {
  const match = String(conference?.startDate || conference?.endDate || '').match(/\d{4}/)
  return match ? match[0] : ''
}

// "Youth Conference" -> "2027 Youth Assignment Report": the year and
// conference name live once, in the letterhead subtitle.
export function reportSubtitle(conference) {
  const name = String(conference?.label || 'Conference').replace(/\s*Conference\s*$/i, '').trim()
  return [conferenceYear(conference), name, 'Assignment Report'].filter(Boolean).join(' ')
}

const reportMeta = (data, verificationCode) => ({
  name: data?.user?.name || data?.name || '',
  zone: data?.user?.zone || data?.zone || '',
  reportId: data?.reportId || '',
  verificationCode: verificationCode || '',
})

export function buildConferenceReportPDF(data, conference, logo = null) {
  const code = data?.verification?.byConference?.[conference?.key] || ''
  const report = new PdfReport(reportSubtitle(conference), data?.date, logo, reportMeta(data, code))
  report.conference(conference || {}, { showLabel: false })
  return report.build()
}

export function buildAllConferencesReportPDF(data, logo = null) {
  const conferences = Array.isArray(data?.conferences) ? data.conferences : []
  const years = [...new Set(conferences.map(conferenceYear).filter(Boolean))]
  const subtitle = [years.length === 1 ? years[0] : '', 'All Conferences Assignment Report']
    .filter(Boolean)
    .join(' ')
  const report = new PdfReport(subtitle, data?.date, logo, reportMeta(data, data?.verification?.all || ''))
  report.summary(conferences)
  for (const conference of conferences) report.conference(conference)
  return report.build()
}

// Downloaded sheet name: "Divine Assignment Report for <member name>".
// A per-conference sheet appends the conference so downloads do not
// overwrite each other; the all-conferences sheet keeps the exact name.
export function reportFilename(conference, date = new Date(), user) {
  const rawName =
    typeof user === 'string' ? user : user?.user?.name || user?.name || ''
  const name = String(rawName).replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim()
  const base = `Divine Assignment Report for ${name || 'HOREMOW Member'}`
  if (!conference) return `${base}.pdf`
  const conf = String(conference.label || conference.key || '')
    .replace(/\s*Conference\s*$/i, '')
    .trim()
  return conf ? `${base} (${conf}).pdf` : `${base}.pdf`
}
