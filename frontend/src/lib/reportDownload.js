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
// Minimal dependency-free PDF writer matching the premium white
// certificate sample: navy/gold lattice border with corner
// medallions, serif letterhead, name/zone columns, overall score,
// classification panel, area rows with progress bars and a round
// gold/green HOREMOW stamp. Small faint HOREMOW watermarks sit
// behind the content on every page - visible on close inspection,
// never drawing attention. ASCII-only text (WinAnsi-safe),
// byte-accurate xref.

const pdfText = (value) =>
  String(value ?? '')
    .replace(/[–—]/g, '-')
    .replace(/·/g, '-')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')

const NAVY = '0.07 0.16 0.25'
const GREEN = '0.05 0.32 0.20'
const GREEN_DEEP = '0.04 0.27 0.17'
const GOLD = '0.66 0.50 0.18'
const GOLD_LIGHT = '0.85 0.71 0.42'
const AMBER = '0.62 0.42 0.08'
const GREY = '0.38 0.42 0.45'
const TRACK = '0.89 0.91 0.92'
const HAIRLINE = '0.85 0.87 0.88'
const RED = '0.62 0.13 0.13'
const RED_PANEL = '0.985 0.95 0.94'
const RED_BORDER = '0.93 0.80 0.77'
const GREEN_PANEL = '0.94 0.97 0.95'
const GREEN_BORDER = '0.72 0.85 0.76'
const WHITE = '1 1 1'
// Watermark ink: a breath darker than the white page.
const WATERMARK = '0.978 0.988 0.984'
const PAGE_W = 595
const PAGE_H = 842
const MARGIN = 64
const RIGHT = PAGE_W - MARGIN

const statusText = (text) => String(text || '').replace(' · ', ': ')

class PdfReport {
  // logo: optional { width, height, rgb: Uint8Array } (HOREMOW logo,
  // decoded by the page via canvas, composited on white). Without
  // it the sheet still downloads cleanly, just without the mark.
  constructor(subtitle, date, logo = null, meta = {}) {
    this.meta = meta || {}
    this.date = date || ''
    this.pages = []
    this.ops = []
    this.logo = logo?.rgb?.length ? logo : null
    this.certificateBackground()
    // Letterhead hierarchy from the sample: centred logo, serif
    // organisation name, gold (HOREMOW), green report subtitle,
    // generated date, double gold rule, then Name | Zone columns.
    // The conference name appears only in that subtitle on a
    // per-conference sheet (never repeated as a section heading).
    if (this.logo) {
      this.ops.push(`q 56 0 0 56 ${(PAGE_W - 56) / 2} ${PAGE_H - 94} cm /Im1 Do Q`)
    }
    this.centered(PAGE_H - 118, 'Holiness Revival Movement Worldwide', 24, true, NAVY, 'serif')
    this.centered(PAGE_H - 136, '(HOREMOW)', 12, true, GOLD)
    this.centered(PAGE_H - 162, subtitle, 18.5, true, GREEN, 'serif')
    this.centered(PAGE_H - 179, `Generated ${this.date}`, 10.5, false, GREY)
    const ruleY = PAGE_H - 192
    this.ops.push(`${GOLD} rg ${MARGIN} ${ruleY} ${RIGHT - MARGIN} 1.4 re f`)
    this.ops.push(`${GOLD_LIGHT} rg ${MARGIN} ${ruleY - 3.5} ${RIGHT - MARGIN} 0.7 re f`)
    const labelY = ruleY - 21
    this.text(MARGIN, labelY, 'Name', 10, false, GREY)
    this.text(PAGE_W / 2 - 12, labelY, 'Zone', 10, false, GREY)
    this.text(MARGIN, labelY - 19, this.meta.name || 'HOREMOW Member', 14.5, true, NAVY)
    this.text(PAGE_W / 2 - 12, labelY - 19, this.meta.zone || '-', 14.5, true, NAVY)
    this.ops.push(`${HAIRLINE} rg ${MARGIN} ${labelY - 31} ${RIGHT - MARGIN} 0.8 re f`)
    this.y = labelY - 57
  }
  textWidth(value, size, bold, serif) {
    const text = String(value ?? '')
    const factor = serif ? 0.92 : 1
    const charW = (ch) =>
      ch === ' '
        ? 0.28
        : 'IJil.,:;|'.includes(ch)
          ? 0.3
          : 'MWmw'.includes(ch)
            ? 0.92
            : /[A-Z]/.test(ch)
              ? 0.72
              : /[0-9]/.test(ch)
                ? 0.667
                : 0.55
    return [...text].reduce((sum, ch) => sum + charW(ch), 0) * size * (bold ? 1.03 : 1) * factor
  }
  text(x, y, value, size = 11, bold = false, colour = NAVY, font = 'sans') {
    const name = font === 'serif' ? (bold ? 'F4' : 'F3') : bold ? 'F2' : 'F1'
    this.ops.push(
      `BT ${colour} rg /${name} ${size} Tf ${round(x)} ${round(y)} Td (${pdfText(value)}) Tj ET`,
    )
  }
  centered(y, value, size, bold = false, colour = NAVY, font = 'sans') {
    const width = this.textWidth(value, size, bold, font === 'serif')
    this.text(Math.max(44, (PAGE_W - width) / 2), y, value, size, bold, colour, font)
  }
  rightText(right, y, value, size, bold = false, colour = NAVY, font = 'sans') {
    this.text(right - this.textWidth(value, size, bold, font === 'serif'), y, value, size, bold, colour, font)
  }
  circle(cx, cy, r, colour, strokeWidth = 0) {
    const k = 0.5523 * r
    const path =
      `${round(cx + r)} ${round(cy)} m ` +
      `${round(cx + r)} ${round(cy + k)} ${round(cx + k)} ${round(cy + r)} ${round(cx)} ${round(cy + r)} c ` +
      `${round(cx - k)} ${round(cy + r)} ${round(cx - r)} ${round(cy + k)} ${round(cx - r)} ${round(cy)} c ` +
      `${round(cx - r)} ${round(cy - k)} ${round(cx - k)} ${round(cy - r)} ${round(cx)} ${round(cy - r)} c ` +
      `${round(cx + k)} ${round(cy - r)} ${round(cx + r)} ${round(cy - k)} ${round(cx + r)} ${round(cy)} c`
    this.ops.push(
      strokeWidth
        ? `q ${colour} RG ${strokeWidth} w ${path} S Q`
        : `${colour} rg ${path} f`,
    )
  }
  certificateBackground() {
    // White page, faint HOREMOW watermarks behind everything, then
    // the premium certificate border: navy outer rule, gold lattice
    // band, fine inner rules, corner medallions and microtext.
    this.ops.push(`${WHITE} rg 0 0 ${PAGE_W} ${PAGE_H} re f`)
    this.watermarks()
    // Gold lattice band between the outer and inner rules.
    const band = (x, y, w, h) => {
      this.ops.push(`q ${x} ${y} ${w} ${h} re W n ${GOLD_LIGHT} RG 0.45 w`)
      for (let d = -h; d < w + h; d += 11) {
        this.ops.push(`${round(x + d)} ${y} m ${round(x + d + h)} ${y + h} l S`)
        this.ops.push(`${round(x + d)} ${y + h} m ${round(x + d + h)} ${y} l S`)
      }
      this.ops.push('Q')
    }
    band(21, PAGE_H - 41, PAGE_W - 42, 20)
    band(21, 21, PAGE_W - 42, 20)
    band(21, 41, 20, PAGE_H - 82)
    band(PAGE_W - 41, 41, 20, PAGE_H - 82)
    const strokeRect = (inset, width, colour) => {
      this.ops.push(
        `q ${colour} RG ${width} w ${inset} ${inset} ${PAGE_W - inset * 2} ${PAGE_H - inset * 2} re S Q`,
      )
    }
    strokeRect(17, 3.4, NAVY)
    strokeRect(21.5, 0.9, GOLD)
    strokeRect(40.5, 0.9, GOLD)
    strokeRect(44, 0.6, GOLD_LIGHT)
    // Corner medallions: navy disc, gold ring, white centre.
    for (const [cx, cy] of [[20, 20], [PAGE_W - 20, 20], [20, PAGE_H - 20], [PAGE_W - 20, PAGE_H - 20]]) {
      this.circle(cx, cy, 13, NAVY)
      this.circle(cx, cy, 9.5, GOLD)
      this.circle(cx, cy, 6, WHITE)
      this.circle(cx, cy, 2.6, NAVY)
    }
    // Microtext inside the top and bottom rules, as on the sample.
    const micro = Array(6).fill('HOREMOW - MY DIVINE ASSIGNMENT').join(' - ') + ' -'
    this.centered(PAGE_H - 50, micro, 4.3, false, GOLD)
    this.centered(47, micro, 4.3, false, GOLD)
  }
  watermarks() {
    // Small faint HOREMOW repeated plenty of times behind the whole
    // sheet, gently angled and offset row to row. Ink sits a breath
    // below white so the marks never draw attention from the report.
    const angle = (-22 * Math.PI) / 180
    const cos = round(Math.cos(angle), 4)
    const sin = round(Math.sin(angle), 4)
    this.ops.push(`q 45 45 ${PAGE_W - 90} ${PAGE_H - 90} re W n`)
    let row = 0
    for (let y = 84; y <= PAGE_H - 64; y += 48, row += 1) {
      const offset = row % 2 ? 118 : 34
      for (let x = offset; x < PAGE_W - 60; x += 156) {
        this.ops.push(
          `BT ${WATERMARK} rg /F2 19 Tf ${cos} ${sin} ${-sin} ${cos} ${x} ${y} Tm (HOREMOW) Tj ET`,
        )
      }
    }
    this.ops.push('Q')
  }
  bar(x, y, width, percent) {
    const filled = Math.min(100, Math.max(0, num(percent))) / 100
    const h = 7
    this.ops.push(`${TRACK} rg ${x} ${y} ${width} ${h} re f`)
    this.circle(x, y + h / 2, h / 2, TRACK)
    this.circle(x + width, y + h / 2, h / 2, TRACK)
    if (filled > 0) {
      const w = Math.max(h, Math.round(width * filled))
      this.ops.push(`${GREEN_DEEP} rg ${x} ${y} ${w} ${h} re f`)
      this.circle(x, y + h / 2, h / 2, GREEN_DEEP)
      this.circle(x + w, y + h / 2, h / 2, GREEN_DEEP)
    }
  }
  ensure(space) {
    if (this.y - space >= 64) return
    this.pages.push(this.ops)
    this.ops = []
    this.certificateBackground()
    this.y = PAGE_H - 84
  }
  classificationBanner(conference) {
    const award = reportClassification(conference?.percent)
    if (!award) return
    this.ensure(86)
    const top = this.y
    const height = 50
    const below = award.short === 'Below target'
    this.ops.push(
      `${below ? RED_PANEL : GREEN_PANEL} rg ${MARGIN} ${top - height} ${RIGHT - MARGIN} ${height} re f`,
    )
    this.ops.push(
      `q ${below ? RED_BORDER : GREEN_BORDER} RG 0.8 w ${MARGIN} ${top - height} ${RIGHT - MARGIN} ${height} re S Q`,
    )
    this.ops.push(`${below ? RED : GREEN} rg ${MARGIN} ${top - height} 5 ${height} re f`)
    this.centered(top - 22, award.label, award.label.length > 16 ? 15.5 : 18, true, below ? RED : GREEN, 'serif')
    this.centered(top - 39, award.message, 10, false, NAVY)
    this.y = top - height - 24
  }
  conference(conference, { showLabel = true } = {}) {
    const status = conferenceStatus(conference)
    this.ensure(120)
    this.text(MARGIN, this.y, showLabel ? conference.label || 'Conference' : 'Overall progress', 20, true, NAVY, 'serif')
    this.rightText(RIGHT, this.y, pct(conference.percent), 32, true, GREEN_DEEP)
    this.y -= 17
    const sub = showLabel && (conference.startDate || conference.endDate)
      ? `${conference.startDate || '-'} to ${conference.endDate || '-'} - ${statusText(status.text)}`
      : statusText(status.text)
    this.text(MARGIN, this.y, sub, 10.5, false, status.met ? GREEN : AMBER)
    this.y -= 15
    this.bar(MARGIN, this.y, RIGHT - MARGIN, conference.percent)
    this.y -= 26
    this.classificationBanner(conference)
    for (const component of conference.components || []) {
      this.ensure(40)
      const s = componentStatus(component)
      this.text(MARGIN, this.y, component.label, 13, true, NAVY)
      this.text(238, this.y, componentAmount(component), 12, false, NAVY)
      this.rightText(392, this.y, pct(component.percent), 12.5, true, GREEN_DEEP)
      this.rightText(RIGHT, this.y, statusText(s.text), 10.5, true, s.met ? GREEN : s.met === false ? AMBER : GREY)
      this.y -= 12
      this.bar(MARGIN, this.y, RIGHT - MARGIN, component.percent)
      this.y -= 24
    }
    this.y -= 6
  }
  summary(conferences) {
    this.ensure(48 + conferences.length * 22)
    this.text(MARGIN, this.y, 'All conferences at a glance', 17, true, NAVY, 'serif')
    this.y -= 26
    for (const conference of conferences) {
      const award = reportClassification(conference.percent)
      this.text(MARGIN, this.y, conference.label, 12, true, NAVY)
      this.rightText(392, this.y, pct(conference.percent), 12.5, true, GREEN_DEEP)
      if (award) {
        this.rightText(RIGHT, this.y, award.short, 11, true, award.short === 'Below target' ? RED : GREEN)
      }
      this.y -= 22
    }
    this.y -= 14
  }
  seal(cx, cy, r) {
    // Circular stamp only: gold serrated rim, green face, ring text
    // and the generated date. No ribbon tails overflowing below.
    // Every text size scales with r so the words fit the face.
    let star = ''
    const points = 36
    for (let i = 0; i <= points * 2; i += 1) {
      const angle = (i / (points * 2)) * Math.PI * 2
      const radius = i % 2 ? r * 0.94 : r
      star += `${round(cx + Math.cos(angle) * radius)} ${round(cy + Math.sin(angle) * radius)} ${i ? 'l' : 'm'} `
    }
    this.ops.push(`${GOLD_LIGHT} rg ${star}f`)
    this.circle(cx, cy, r * 0.87, GOLD)
    this.circle(cx, cy, r * 0.81, GREEN_DEEP)
    this.circle(cx, cy, r * 0.60, GOLD, 0.9)
    const ringSize = r * 0.112
    this.arcText(cx, cy, r * 0.705, 'HOLINESS REVIVAL MOVEMENT', ringSize, true)
    this.arcText(cx, cy, r * 0.705, 'WORLDWIDE', ringSize, false)
    this.centeredAt(cx, cy + r * 0.30, '* * *', r * 0.15, true, GOLD_LIGHT)
    this.centeredAt(cx, cy + r * 0.03, 'HOREMOW', r * 0.215, true, '0.96 0.90 0.74', 'serif')
    this.ops.push(`${GOLD_LIGHT} rg ${round(cx - r * 0.32)} ${round(cy - r * 0.11)} ${round(r * 0.64)} 0.9 re f`)
    this.centeredAt(cx, cy - r * 0.32, sealDate(this.date), r * 0.165, true, '0.96 0.90 0.74')
  }
  centeredAt(cx, y, value, size, bold, colour, font = 'sans') {
    this.text(cx - this.textWidth(value, size, bold, font === 'serif') / 2, y, value, size, bold, colour, font)
  }
  arcText(cx, cy, radius, value, size, top) {
    const chars = [...value]
    const spread = top ? 2.02 : 0.92
    chars.forEach((ch, i) => {
      const t = chars.length === 1 ? 0.5 : i / (chars.length - 1)
      const angle = top
        ? Math.PI / 2 + spread / 2 - t * spread
        : -Math.PI / 2 - spread / 2 + t * spread
      const rotate = top ? angle - Math.PI / 2 : angle + Math.PI / 2
      // Centre each glyph on its arc point (half its width back
      // along the tangent, half its height toward the centre) so
      // the ring text sits evenly inside the stamp face.
      const halfW = this.textWidth(ch, size, true, false) / 2
      const x =
        cx + Math.cos(angle) * radius - Math.cos(rotate) * halfW - Math.cos(angle) * size * 0.36
      const y =
        cy + Math.sin(angle) * radius - Math.sin(rotate) * halfW - Math.sin(angle) * size * 0.36
      const cos = round(Math.cos(rotate), 4)
      const sin = round(Math.sin(rotate), 4)
      this.ops.push(
        `BT 0.96 0.90 0.74 rg /F2 ${size} Tf ${cos} ${sin} ${-sin} ${cos} ${round(x)} ${round(y)} Tm (${pdfText(ch)}) Tj ET`,
      )
    })
  }
  finishSection() {
    // Anchor the stamp block low on the sheet, as on the sample,
    // instead of crowding it under the last row. The verification
    // code and report ID stay in the PDF metadata only - nothing
    // of them is printed on the sheet.
    this.y = Math.min(this.y, 252)
    this.ensure(152)
    const top = this.y
    this.ops.push(`${GOLD_LIGHT} rg ${MARGIN} ${top} ${RIGHT - MARGIN} 0.9 re f`)
    this.text(MARGIN, top - 112, 'MY DIVINE ASSIGNMENT', 12.5, true, GREEN, 'serif')
    this.text(MARGIN, top - 130, 'HOREMOW Assignment Tracker', 10, false, GREY)
    // Bigger round stamp so its ring text fits properly.
    this.seal(RIGHT - 64, top - 72, 62)
    this.y = top - 152
  }
  build() {
    this.finishSection()
    this.pages.push(this.ops)
    // Footer on every page, centred as on the sample. Confidential
    // identity also rides in the PDF metadata and verification code.
    this.pages.forEach((ops, i) => {
      const footer = [
        this.meta.name || 'HOREMOW Member',
        this.meta.zone || '',
        `Page ${i + 1} of ${this.pages.length}`,
      ].filter(Boolean).join('  |  ')
      const width = this.textWidth(footer, 8.5, false, false)
      ops.push(
        `BT ${GREY} rg /F1 8.5 Tf ${round((PAGE_W - width) / 2)} 58 Td (${pdfText(footer)}) Tj ET`,
      )
    })
    const objects = []
    const add = (body) => objects.push(body)
    add('<< /Type /Catalog /Pages 2 0 R >>')
    const firstPageId = this.logo ? 8 : 7
    const pageIds = this.pages.map((_, i) => firstPageId + i * 2)
    add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`)
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>')
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>')
    if (this.logo) {
      add({
        dict:
          `<< /Type /XObject /Subtype /Image /Width ${this.logo.width} /Height ${this.logo.height} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${this.logo.rgb.length} >>`,
        bytes: this.logo.rgb,
      })
    }
    const xobject = this.logo ? ' /XObject << /Im1 7 0 R >>' : ''
    this.pages.forEach((ops, i) => {
      const contentId = firstPageId + 1 + i * 2
      add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
          `/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >>${xobject} >> /Contents ${contentId} 0 R >>`,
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

const round = (value, places = 2) => Math.round(value * 10 ** places) / 10 ** places

// "December 27, 2026" -> "27 DEC 2026" for the seal face.
const sealDate = (date) => {
  const match = String(date || '').match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/)
  if (!match) return String(date || '').toUpperCase()
  return `${match[2]} ${match[1].slice(0, 3).toUpperCase()} ${match[3]}`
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
