import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contentDisposition, parseRange, resolveContentType } from '../lib/gridfs.js'
import { layoutText } from '../lib/pdf-text.js'

test('parseRange: single, suffix, open-ended, clamped', () => {
  assert.deepEqual(parseRange('bytes=0-99', 1000), { start: 0, end: 99 })
  assert.deepEqual(parseRange('bytes=900-', 1000), { start: 900, end: 999 })
  assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 })
  assert.deepEqual(parseRange('bytes=0-99999', 1000), { start: 0, end: 999 })
})

test('parseRange: unsatisfiable is 416, invalid/multi-range is ignored (serve whole file)', () => {
  assert.equal(parseRange('bytes=1000-', 1000), 'unsatisfiable')
  assert.equal(parseRange('bytes=-0', 1000), 'unsatisfiable')
  assert.equal(parseRange('bytes=0-99,200-299', 1000), null)
  assert.equal(parseRange('items=0-99', 1000), null)
  assert.equal(parseRange('', 1000), null)
  assert.equal(parseRange(undefined, 1000), null)
})

test('resolveContentType: a book PDF never degrades to octet-stream', () => {
  assert.equal(resolveContentType('application/pdf', 'application/pdf'), 'application/pdf')
  assert.equal(resolveContentType('application/octet-stream', 'application/pdf'), 'application/pdf')
  assert.equal(resolveContentType('', 'application/pdf'), 'application/pdf')
  assert.equal(resolveContentType('image/png', 'image/jpeg'), 'image/png')
  assert.equal(resolveContentType('text/html', 'application/pdf'), 'application/pdf')
})

test('contentDisposition: unicode filename cannot throw, extension guaranteed', () => {
  const header = contentDisposition('God’s Book – Part 1', 'application/pdf')
  assert.match(header, /^inline; filename="[^"]+\.pdf"; filename\*=UTF-8''/)
  // Every byte of the header value must be latin1-safe for Node.
  assert.ok([...header].every((ch) => ch.charCodeAt(0) <= 0xff))
  assert.match(contentDisposition('cover', 'image/jpeg'), /filename="cover\.jpg"/)
  assert.match(contentDisposition('book.pdf', 'application/pdf'), /filename="book\.pdf"/)
})

test('layoutText: two columns read down left then right; hyphen split rejoins', () => {
  const item = (str, x, y, w = 40) => ({ str, width: w, height: 10, transform: [10, 0, 0, 10, x, y] })
  const items = []
  for (let i = 0; i < 6; i += 1) {
    items.push(item(`Left${i}`, 50, 700 - i * 20), item(`line${i}`, 100, 700 - i * 20))
    items.push(item(`Right${i}`, 320, 700 - i * 20), item(`side${i}`, 370, 700 - i * 20))
  }
  const out = layoutText(items)
  assert.ok(out.indexOf('Left5') < out.indexOf('Right0'), out)
  assert.match(out, /Left0 line0/)

  const hyphen = layoutText([
    item('Salva-', 50, 700, 35),
    item('tion is by grace and faith in Christ Jesus our Lord.', 50, 686, 260),
  ])
  assert.match(hyphen, /Salvation is by grace/)
})
