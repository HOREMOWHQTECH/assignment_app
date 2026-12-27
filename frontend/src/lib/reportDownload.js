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

// Certificate classification from the conference score itself:
// a full 100% is First Class, 80% and above is Second Class, and
// anything below 80% has not reached the expected target, so it
// does not qualify for a reward.
export function reportClassification(percent) {
  if (percent === null || percent === undefined || !Number.isFinite(Number(percent))) return null
  const score = Number(percent)
  if (score >= 100) {
    return {
      label: 'FIRST CLASS',
      short: 'First Class',
      message: 'Excellent - you have completed the full assignment target and qualified for a reward.',
    }
  }
  if (score >= 80) {
    return {
      label: 'SECOND CLASS',
      short: 'Second Class',
      message: 'Well done - you have reached the expected target and qualified for a reward.',
    }
  }
  return {
    label: 'BELOW THE EXPECTED TARGET',
    short: 'Below target',
    message:
      'You scored less than the expected target, so you are not qualified to receive a reward.',
  }
}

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

const GREEN = '0.10 0.35 0.22'
const AMBER = '0.55 0.36 0.08'
const GREY = '0.42 0.35 0.26'
const TRACK = '0.82 0.72 0.52'
const RED = '0.55 0.16 0.10'
// Ancient brown paper certificate palette.
const PAPER = '0.93 0.85 0.66'
const PAPER_EDGE = '0.84 0.71 0.47'
const PAPER_DEEP = '0.88 0.77 0.54'
const BROWN = '0.30 0.19 0.09'
const GOLD = '0.62 0.45 0.16'
const INK = '0.20 0.13 0.07'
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
    const top = PAGE_H - 52
    this.certificateBackground()
    if (this.logo) {
      this.ops.push(`q 38 0 0 38 ${(PAGE_W - 38) / 2} ${top - 38} cm /Im1 Do Q`)
    }
    this.centered(top - 56, 'HOLINESS REVIVAL MOVEMENT WORLDWIDE (HOREMOW)', 14.5, true, BROWN)
    this.centered(top - 76, subtitle, 13, true, GREEN)
    this.centered(top - 92, `Generated ${date || ''}`, 9.5, false, GREY)
    // Confidential identity block: whose sheet this is, plus the
    // unique report ID and server-signed verification code bound to
    // the name, zone and numbers below (backend/lib/report.js).
    let lineY = top - 108
    this.centered(lineY, 'C O N F I D E N T I A L', 8.5, true, RED)
    lineY -= 16
    const identity = [
      this.meta.name ? `Name: ${this.meta.name}` : '',
      this.meta.zone ? `Zone: ${this.meta.zone}` : '',
    ].filter(Boolean).join('  |  ')
    if (identity) { this.centered(lineY, identity, 11, true, BROWN); lineY -= 15 }
    const marks = [
      this.meta.reportId ? `Report ID: ${this.meta.reportId}` : '',
      this.meta.verificationCode ? `Verification: ${this.meta.verificationCode}` : '',
    ].filter(Boolean).join('  |  ')
    if (marks) { this.centered(lineY, marks, 8.5, false, GREY); lineY -= 13 }
    this.ops.push(`${GOLD} rg ${MARGIN} ${lineY} ${RIGHT - MARGIN} 1.6 re f`)
    this.ops.push(`${BROWN} rg ${MARGIN} ${lineY - 3} ${RIGHT - MARGIN} 0.7 re f`)
    this.y = lineY - 26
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
  certificateBackground() {
    // Ancient brown paper with a certificate border on every page:
    // aged parchment fill, darker burnt edges, subtle fibre speckles,
    // then a double-rule border (thick brown outside, fine gold
    // inside) with diamond corner ornaments. No background
    // watermark text - the sheet stays clean and readable.
    this.ops.push(`${PAPER} rg 0 0 ${PAGE_W} ${PAGE_H} re f`)
    // Aged edges: soft darker bands fading in from each side.
    for (let i = 0; i < 5; i += 1) {
      const inset = i * 7
      const tone = i % 2 ? PAPER_EDGE : PAPER_DEEP
      this.ops.push(`${tone} rg 0 ${inset} ${PAGE_W} 7 re f`)
      this.ops.push(`${tone} rg 0 ${PAGE_H - inset - 7} ${PAGE_W} 7 re f`)
      this.ops.push(`${tone} rg ${inset} 0 7 ${PAGE_H} re f`)
      this.ops.push(`${tone} rg ${PAGE_W - inset - 7} 0 7 ${PAGE_H} re f`)
    }
    // Deterministic fibre speckles so every sheet ages the same way.
    let seed = 20261227
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    for (let i = 0; i < 260; i += 1) {
      const x = Math.round(30 + rand() * (PAGE_W - 60))
      const y = Math.round(30 + rand() * (PAGE_H - 60))
      const size = rand() > 0.85 ? 2 : 1
      this.ops.push(`${rand() > 0.5 ? PAPER_DEEP : PAPER_EDGE} rg ${x} ${y} ${size} ${size} re f`)
    }
    // Certificate border: thick brown rule, fine gold rule inside it,
    // and a second hairline, with diamond ornaments at the corners.
    const strokeRect = (inset, width, colour) => {
      this.ops.push(
        `q ${colour} RG ${width} w ${inset} ${inset} ${PAGE_W - inset * 2} ${PAGE_H - inset * 2} re S Q`,
      )
    }
    strokeRect(22, 3.2, BROWN)
    strokeRect(29, 1.1, GOLD)
    strokeRect(34, 0.6, BROWN)
    const diamond = (cx, cy) => {
      this.ops.push(
        `${GOLD} rg ${cx} ${cy + 7} m ${cx + 7} ${cy} l ${cx} ${cy - 7} l ${cx - 7} ${cy} l f`,
      )
      this.ops.push(`${BROWN} rg ${cx - 2} ${cy - 2} 4 4 re f`)
    }
    diamond(22, 22)
    diamond(PAGE_W - 22, 22)
    diamond(22, PAGE_H - 22)
    diamond(PAGE_W - 22, PAGE_H - 22)
    diamond(PAGE_W / 2, 22)
    diamond(PAGE_W / 2, PAGE_H - 22)
  }
  text(x, y, value, size = 11, bold = false, colour = INK) {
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
    if (this.y - space >= MARGIN + 16) return
    this.pages.push(this.ops)
    this.ops = []
    this.certificateBackground()
    this.y = PAGE_H - MARGIN - 12
  }
  classificationBanner(conference) {
    const award = reportClassification(conference?.percent)
    if (!award) return
    this.ensure(64)
    const top = this.y + 8
    const height = 48
    // Framed award panel inside the certificate: deep parchment fill,
    // gold rule, classification centred large, verdict beneath it.
    this.ops.push(`${PAPER_DEEP} rg ${MARGIN} ${top - height} ${RIGHT - MARGIN} ${height} re f`)
    this.ops.push(
      `q ${GOLD} RG 1.1 w ${MARGIN} ${top - height} ${RIGHT - MARGIN} ${height} re S Q`,
    )
    this.ops.push(
      `q ${BROWN} RG 0.5 w ${MARGIN + 4} ${top - height + 4} ${RIGHT - MARGIN - 8} ${height - 8} re S Q`,
    )
    const colour = award.short === 'Below target' ? RED : GREEN
    this.centered(top - 22, award.label, award.label.length > 16 ? 14 : 17, true, colour)
    this.centered(top - 39, award.message, 9.5, false, BROWN)
    this.y = top - height - 20
  }
  conference(conference, { showLabel = true } = {}) {
    const status = conferenceStatus(conference)
    this.ensure(90)
    this.text(MARGIN, this.y, showLabel ? conference.label || 'Conference' : 'Overall progress', 17, true, BROWN)
    this.text(RIGHT - 70, this.y, pct(conference.percent), 20, true, GREEN)
    this.y -= 16
    if (conference.startDate || conference.endDate) {
      this.text(MARGIN, this.y, `${conference.startDate || '-'} to ${conference.endDate || '-'}`, 10, false, GREY)
    }
    this.text(RIGHT - 170, this.y, status.text, 10, true, status.met ? GREEN : AMBER)
    this.y -= 14
    this.bar(MARGIN, this.y, RIGHT - MARGIN, conference.percent)
    this.y -= 24
    this.classificationBanner(conference)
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
    this.text(MARGIN, this.y, 'All conferences at a glance', 15, true, BROWN)
    this.y -= 22
    for (const conference of conferences) {
      const award = reportClassification(conference.percent)
      this.text(MARGIN, this.y, conference.label, 11, true)
      this.text(330, this.y, pct(conference.percent), 11, true, GREEN)
      if (award) {
        this.text(390, this.y, award.short, 10, true, award.short === 'Below target' ? RED : GREEN)
      }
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
      ops.push(`BT ${GREY} rg /F1 8 Tf ${MARGIN} 46 Td (${pdfText(footer)}) Tj ET`)
      if (this.meta.reportId) {
        const micro = Array(6).fill(this.meta.reportId).join('   ')
        ops.push(`BT ${PAPER_EDGE} rg /F1 6 Tf ${MARGIN} 38 Td (${pdfText(micro)}) Tj ET`)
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
