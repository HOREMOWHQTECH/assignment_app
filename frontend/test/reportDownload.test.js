import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildAllConferencesReportHTML,
  buildConferenceReportHTML,
  componentAmount,
  componentStatus,
  conferenceStatus,
  reportFilename,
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
const data = { date: 'December 27, 2026', overall: 42.5, conferences: [women, general] }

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

test('per-conference download shows that conference only, with met status', () => {
  const html = buildConferenceReportHTML(data, women)
  assert.match(html, /Women Conference Report/)
  assert.match(html, /Target met/)
  assert.match(html, /95h \/ 95h/)
  assert.doesNotMatch(html, /General Conference/)
})

test('all-conferences download shows every conference performance at once', () => {
  const html = buildAllConferencesReportHTML(data)
  assert.match(html, /All conferences at a glance/)
  assert.match(html, /Women Conference/)
  assert.match(html, /General Conference/)
  assert.match(html, /42\.5%/)
  assert.match(html, /Not yet met/)
})

test('labels are escaped and filenames are per conference', () => {
  const evil = { ...general, label: '<script>x</script>' }
  assert.doesNotMatch(buildConferenceReportHTML(data, evil), /<script>x/)
  assert.equal(
    reportFilename(women, new Date('2026-12-27T00:00:00Z')),
    'horemow-women-report-2026-12-27.html',
  )
  assert.equal(
    reportFilename(null, new Date('2026-12-27T00:00:00Z')),
    'horemow-all-conferences-report-2026-12-27.html',
  )
})
