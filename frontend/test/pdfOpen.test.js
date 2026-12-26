import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyPdfError, pdfBytesProblem, pdfHeaderOffset, renderScale, withDeadline } from '../src/lib/pdfOpen.js'

const bytes = (text) => new TextEncoder().encode(text)

test('pdfBytesProblem: complete PDF passes, leading junk tolerated', () => {
  assert.equal(pdfBytesProblem(bytes('%PDF-1.7\nbody\n%%EOF')), null)
  assert.equal(pdfHeaderOffset(bytes('\n\n%PDF-1.4\n%%EOF')), 2)
  assert.equal(pdfBytesProblem(bytes('\n\n%PDF-1.4\n%%EOF')), null)
})

test('pdfBytesProblem: truncated and non-PDF downloads are rejected before caching', () => {
  assert.equal(pdfBytesProblem(bytes('%PDF-1.7\npartial download')), 'truncated')
  assert.equal(pdfBytesProblem(bytes('<!DOCTYPE html><html>')), 'not-pdf')
  assert.equal(pdfBytesProblem(bytes('')), 'empty')
})

test('classifyPdfError: worker/cache, auth, corrupt, range, password', () => {
  assert.equal(classifyPdfError(new Error('Setting up fake worker failed')).fallback, 'purge-cache')
  assert.equal(classifyPdfError(Object.assign(new Error('nope'), { status: 401 })).kind, 'auth')
  assert.equal(classifyPdfError(Object.assign(new Error('gone'), { status: 404 })).kind, 'network')
  assert.equal(classifyPdfError(new Error('Invalid PDF structure')).kind, 'corrupt')
  assert.equal(classifyPdfError(new Error('Unexpected server response (416)')).kind, 'range')
  const password = new Error('password required')
  password.name = 'PasswordException'
  assert.equal(classifyPdfError(password).kind, 'password')
})

test('renderScale: width and area caps keep mobile Safari canvases valid', () => {
  const scale = renderScale({ pageWidth: 612, pageHeight: 792, scale: 3, dpr: 2 })
  assert.ok(612 * scale <= 2400)
  assert.ok(612 * scale * 792 * scale <= 12_000_001)
  const tall = renderScale({ pageWidth: 300, pageHeight: 3000, scale: 2, dpr: 2 })
  assert.ok(300 * tall * 3000 * tall <= 12_000_001)
})

test('withDeadline: a hung open rejects as TimeoutError instead of sitting at 100%', async () => {
  await assert.rejects(withDeadline(new Promise(() => {}), 10), (error) => error.name === 'TimeoutError')
  assert.equal(await withDeadline(Promise.resolve('ok'), 1000), 'ok')
})
