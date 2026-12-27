import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildAllConferencesReportPDF,
  buildConferenceReportPDF,
  componentAmount,
  componentStatus,
  conferenceStatus,
  reportClassification,
  reportFilename,
  reportSubtitle,
} from '../src/lib/reportDownload.js'

const women = {
  key: 'women',
  label: 'Women Conference',
  startDate: '2027-04-06',
  endDate: '2027-04-09',
  percent: 100,
  components: [
    { key: 'prayers', label: 'Prayer', logged: 5700, target: 5700, remaining: 0, percent: 100, unit: 'minutes' },
    { key: 'books', label: 'Books', logged: 3, target: 3, remaining: 0, percent: 100, unit: 'books' },
    { key: 'messages', label: 'Messages', logged: 30, target: 30, remaining: 0, percent: 100, unit: 'messages' },
  ],
}
const general = {
  key: 'general',
  label: 'General Conference',
  startDate: '2027-12-14',
  endDate: '2027-12-17',
  percent: 42.5,
  components: [
    { key: 'prayers', label: 'Prayer', logged: 6000, target: 20820, remaining: 14820, percent: 28.8, unit: 'minutes' },
    { key: 'books', label: 'Books', logged: 9, target: 9, remaining: 0, percent: 100, unit: 'books' },
    { key: 'souls', label: 'Soul Winning', logged: 0, target: 0, remaining: 0, percent: null, unit: 'souls' },
  ],
}
const data = {
  date: 'December 27, 2026',
  overall: 42.5,
  conferences: [women, general],
  user: { name: 'Joy Idara', zone: 'Garki Zone' },
  reportId: 'HOR-20261227-ABCD1234',
  verification: { all: 'AAAA-BBBB-CCCC-DDDD', byConference: { women: '1111-2222-3333-4444', general: '5555-6666-7777-8888' } },
  confidential: true,
}

test('conference target met only when every targeted area is met', () => {
  assert.deepEqual(conferenceStatus(women), { met: true, text: 'Target met' })
  const status = conferenceStatus(general)
  assert.equal(status.met, false)
  assert.match(status.text, /Not yet met · 1\/2 areas met/)
  assert.deepEqual(conferenceStatus({ components: [] }), { met: null, text: 'No target set' })
})

test('component status and prayer hours display', () => {
  assert.equal(componentAmount(general.components[0]), '100h / 347h')
  assert.match(componentStatus(general.components[0]).text, /Not yet met · 247h left/)
  assert.equal(componentStatus(general.components[1]).text, 'Target met')
  assert.equal(componentStatus(general.components[2]).text, 'No target set')
})

const asText = (bytes) => Buffer.from(bytes).toString('latin1')

test('per-conference download is a PDF of that conference only, with met status', () => {
  const pdf = buildConferenceReportPDF(data, women)
  const text = asText(pdf)
  assert.match(text, /^%PDF-1\.4/)
  // Corporate letterhead hierarchy, conference named once only.
  assert.match(text, /Holiness Revival Movement Worldwide/)
  assert.ok(text.includes('\\(HOREMOW\\)'))
  assert.match(text, /2027 Women Assignment Report/)
  assert.match(text, /Generated December 27, 2026/)
  assert.ok(text.indexOf('Holiness Revival') < text.indexOf('2027 Women Assignment Report'))
  assert.ok(text.indexOf('2027 Women Assignment Report') < text.indexOf('Generated December'))
  assert.equal((text.match(/Women/g) || []).length, 1)
  assert.doesNotMatch(text, /Women Conference/)
  assert.match(text, /Target met/)
  assert.match(text, /95h \/ 95h/)
  // Identity sheet: name/zone columns. Verification code and report
  // ID are metadata-only now - never printed on the sheet.
  assert.match(text, /\(Name\)/)
  assert.match(text, /\(Joy Idara\)/)
  assert.match(text, /\(Zone\)/)
  assert.match(text, /\(Garki Zone\)/)
  assert.doesNotMatch(text, /\(Verification\)/)
  assert.doesNotMatch(text, /Report ID HOR-20261227-ABCD1234/)
  assert.doesNotMatch(text, /\(1111-2222-3333-4444\)/)
  assert.doesNotMatch(text, /AAAA-BBBB/)
  // Premium white certificate: white page, navy outer rule, gold
  // lattice band, corner medallions, microtext, seal.
  assert.match(text, /1 1 1 rg 0 0 595 842 re f/)
  assert.match(text, /0\.07 0\.16 0\.25 RG 3\.4 w 17 17 561 808 re S/)
  assert.match(text, /HOREMOW - MY DIVINE ASSIGNMENT/)
  assert.match(text, /\(MY DIVINE ASSIGNMENT\)/)
  assert.match(text, /27 DEC 2026/)
  // Stamp carries only HOREMOW + generated date: no ring text.
  assert.doesNotMatch(text, /HOLINESS REVIVAL MOVEMENT/)
  assert.doesNotMatch(text, /WORLDWIDE/)
  assert.doesNotMatch(text, /\(\* \* \*\)/)
  // Both stamp lines perfectly centred on the seal centre
  // (cx = 595 - 64 - 64 = 467) at modest sizes, not too big.
  const stampName = text.match(/0\.96 0\.90 0\.74 rg \/F4 ([\d.]+) Tf ([\d.]+) ([\d.]+) Td \(HOREMOW\)/)
  assert.ok(stampName, 'stamp HOREMOW line present')
  assert.ok(Number(stampName[1]) <= 12, `stamp text not too big, got ${stampName[1]}`)
  const stampDate = text.match(/0\.96 0\.90 0\.74 rg \/F2 ([\d.]+) Tf ([\d.]+) ([\d.]+) Td \(27 DEC 2026\)/)
  assert.ok(stampDate, 'stamp date line present')
  assert.ok(Number(stampDate[1]) <= 9, `stamp date not too big, got ${stampDate[1]}`)
  // Centred: x + half the rendered width lands on cx for both.
  const nameHalf = (5.44 * Number(stampName[1]) * 1.03 * 0.92) / 2
  assert.ok(Math.abs(Number(stampName[2]) + nameHalf - 467) < 0.6, 'HOREMOW centred in stamp')
  const dateHalf = (6.722 * Number(stampDate[1]) * 1.03) / 2
  assert.ok(Math.abs(Number(stampDate[2]) + dateHalf - 467) < 0.6, 'date centred in stamp')
  // Balanced around the seal centre: name baseline just above,
  // date baseline just below, divider between them.
  assert.ok(Number(stampName[3]) > Number(stampDate[3]))
  assert.ok(Number(stampName[3]) - Number(stampDate[3]) < 20, 'stamp lines sit close, centred as a pair')
  // Faint HOREMOW watermarks behind the content, all over the page:
  // near-white ink, repeated, rotated - never attention-grabbing.
  const watermarks = text.match(/0\.978 0\.988 0\.984 rg \/F2 19 Tf [^\n]*\(HOREMOW\)/g) || []
  assert.ok(watermarks.length >= 40, `expected plenty of small watermarks, got ${watermarks.length}`)
  assert.doesNotMatch(text, /CONFIDENTIAL - HOR-20261227-ABCD1234/)
  // 100% score is First Class.
  assert.match(text, /FIRST CLASS/)
  assert.match(text, /completed the full assignment target and qualified for a reward/)
  assert.match(text, /Joy Idara - Garki Zone/)
  assert.match(text, /\/Title \(Divine Assignment Report for Joy Idara - HOR-20261227-ABCD1234\)/)
  assert.match(text, /Page 1 of 1/)
  assert.doesNotMatch(text, /General Conference/)
  assert.match(text, /%%EOF$/)
})

test('all-conferences PDF shows every conference performance at once', () => {
  const text = asText(buildAllConferencesReportPDF(data))
  assert.match(text, /^%PDF-1\.4/)
  assert.match(text, /Holiness Revival Movement Worldwide/)
  assert.ok(text.includes('\\(HOREMOW\\)'))
  assert.match(text, /2027 All Conferences Assignment Report/)
  assert.match(text, /All conferences at a glance/)
  assert.match(text, /Women Conference/)
  assert.match(text, /General Conference/)
  assert.match(text, /42\.5%/)
  assert.match(text, /Not yet met/)
  assert.match(text, /First Class/)
  assert.match(text, /BELOW THE EXPECTED TARGET/)
  assert.match(
    text,
    /You scored less than the expected target, so you are not qualified to receive a reward\./,
  )
  assert.match(text, /\(Joy Idara\)/)
  assert.match(text, /\(Garki Zone\)/)
  assert.doesNotMatch(text, /\(AAAA-BBBB-CCCC-DDDD\)/)
  assert.doesNotMatch(text, /Report ID HOR-/)
  assert.match(text, /0\.978 0\.988 0\.984 rg \/F2 19 Tf/)
})

test('HOREMOW logo embeds in the PDF sheet header when supplied', () => {
  const logo = { width: 2, height: 2, rgb: new Uint8Array(12).fill(0x0a) }
  const text = asText(buildConferenceReportPDF(data, women, logo))
  assert.match(text, /\/Subtype \/Image/)
  assert.match(text, /\/Im1 Do/)
  assert.match(text, /q 56 0 0 56 /) // letterhead logo as on the sample
  // xref offset must point at the xref table even with binary logo bytes
  const startxref = Number(text.match(/startxref\n(\d+)/)[1])
  assert.equal(text.slice(startxref, startxref + 4), 'xref')
})

test('labels are escaped and filenames are per-conference PDFs', () => {
  const evil = { ...general, label: 'General (x) \\ y' }
  assert.match(asText(buildAllConferencesReportPDF({ ...data, conferences: [evil] })), /General \\\(x\\\)/)
  assert.equal(reportSubtitle({ label: 'Youth Conference', startDate: '2027-08-31' }), '2027 Youth Assignment Report')
  assert.equal(
    reportFilename(women, new Date('2026-12-27T00:00:00Z'), data),
    'Divine Assignment Report for Joy Idara (Women).pdf',
  )
  assert.equal(
    reportFilename(null, new Date('2026-12-27T00:00:00Z'), data),
    'Divine Assignment Report for Joy Idara.pdf',
  )
  assert.equal(
    reportFilename(null, new Date('2026-12-27T00:00:00Z')),
    'Divine Assignment Report for HOREMOW Member.pdf',
  )
})

test('classification: 100 First Class, 80+ Second Class, below 80 not qualified', () => {
  assert.equal(reportClassification(100).label, 'FIRST CLASS')
  assert.equal(reportClassification(99.9).label, 'SECOND CLASS')
  assert.equal(reportClassification(80).label, 'SECOND CLASS')
  const below = reportClassification(79.9)
  assert.equal(below.label, 'BELOW THE EXPECTED TARGET')
  assert.equal(
    below.message,
    'You scored less than the expected target, so you are not qualified to receive a reward.',
  )
  assert.equal(reportClassification(null), null)
  const second = asText(buildConferenceReportPDF(data, { ...general, percent: 85 }))
  assert.match(second, /SECOND CLASS/)
  assert.match(second, /reached the expected target and qualified for a reward/)
})
