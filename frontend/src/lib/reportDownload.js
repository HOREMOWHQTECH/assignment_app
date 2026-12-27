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
const PAGE_W = 595
const PAGE_H = 842
const MARGIN = 48
const RIGHT = PAGE_W - MARGIN

class PdfReport {
  // logo: optional { width, height, rgb: Uint8Array } (HOREMOW logo,
  // decoded by the page via canvas). Without it the sheet still
  // downloads cleanly, just without the mark.
  constructor(subtitle, date, logo = null) {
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
    this.centered(top - 56, 'HOLINESS REVIVAL MOVEMENT WORLDWIDE (HOREMOW)', 14.5, true)
    this.centered(top - 74, subtitle, 12.5, true, GREEN)
    this.centered(top - 90, `Generated ${date || ''}`, 9.5, false, GREY)
    this.ops.push(`${GREEN} rg ${MARGIN} ${top - 102} ${RIGHT - MARGIN} 1.6 re f`)
    this.ops.push(`${TRACK} rg ${MARGIN} ${top - 105} ${RIGHT - MARGIN} 0.8 re f`)
    this.y = top - 128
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
    tail += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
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

export function buildConferenceReportPDF(data, conference, logo = null) {
  const report = new PdfReport(reportSubtitle(conference), data?.date, logo)
  report.conference(conference || {}, { showLabel: false })
  return report.build()
}

export function buildAllConferencesReportPDF(data, logo = null) {
  const conferences = Array.isArray(data?.conferences) ? data.conferences : []
  const years = [...new Set(conferences.map(conferenceYear).filter(Boolean))]
  const subtitle = [years.length === 1 ? years[0] : '', 'All Conferences Assignment Report']
    .filter(Boolean)
    .join(' ')
  const report = new PdfReport(subtitle, data?.date, logo)
  report.summary(conferences)
  for (const conference of conferences) report.conference(conference)
  return report.build()
}

export function reportFilename(conference, date = new Date()) {
  const stamp = date.toISOString().slice(0, 10)
  const slug = String(conference?.key || conference?.label || 'all-conferences')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `horemow-${slug || 'all-conferences'}-report-${stamp}.pdf`
}
