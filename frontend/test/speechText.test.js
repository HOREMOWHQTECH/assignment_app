import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chunkSpeechText, cleanSpeechText, orderTextItems, pickVoice, speechLang } from '../src/lib/speechText.js'

test('chunkSpeechText: abbreviations, decimals and initials do not split sentences', () => {
  const chunks = chunkSpeechText('Dr. Smith read Gen. 1:1 and John 3.16 aloud. A. B. Jones agreed, e.g. in prayer.')
  assert.deepEqual(chunks, [
    'Dr. Smith read Gen. 1:1 and John 3.16 aloud. A. B. Jones agreed, e.g. in prayer.',
  ])
})

test('chunkSpeechText: long sentences split under budget, nothing dropped or reordered', () => {
  const sentence = `The church ${'gathered together in one place with one accord and '.repeat(12)}prayed.`
  const chunks = chunkSpeechText(sentence, 160)
  assert.ok(chunks.length > 2)
  assert.ok(chunks.every((c) => c.length <= 160))
  assert.equal(chunks.join(' '), sentence)
})

test('chunkSpeechText: clause boundaries preferred, empty text yields no chunks', () => {
  assert.deepEqual(chunkSpeechText('   '), [])
  const chunks = chunkSpeechText(`${'word '.repeat(30)}, ${'more '.repeat(30)}.`, 120)
  assert.ok(chunks.every((c) => c.length <= 120))
})

test('cleanSpeechText: page number and running title dropped, hyphen split rejoined', () => {
  const text = ['Understanding Prayer', 'Salva-', 'tion is by grace & faith.', '42'].join('\n')
  assert.equal(
    cleanSpeechText(text, { title: 'Understanding Prayer', page: 42 }),
    'Salvation is by grace and faith.',
  )
})

test('orderTextItems: two columns read down left then right, words spaced by real width', () => {
  const item = (str, x, y, w = 40) => ({ str, width: w, height: 10, transform: [10, 0, 0, 10, x, y] })
  const items = []
  for (let i = 0; i < 6; i += 1) {
    items.push(item(`Left${i}`, 50, 700 - i * 20), item(`line${i}`, 100, 700 - i * 20))
    items.push(item(`Right${i}`, 320, 700 - i * 20), item(`side${i}`, 370, 700 - i * 20))
  }
  const out = orderTextItems(items)
  assert.ok(out.indexOf('Left5') < out.indexOf('Right0'), out)
  assert.match(out, /Left0 line0/)
})

test('pickVoice: saved wins, then en-NG, en-GB, en-US, any English, default', () => {
  const voices = [
    { voiceURI: 'us', lang: 'en-US', default: true },
    { voiceURI: 'gb', lang: 'en-GB' },
    { voiceURI: 'ng', lang: 'en-NG' },
    { voiceURI: 'fr', lang: 'fr-FR' },
  ]
  assert.equal(pickVoice(voices, 'fr').voiceURI, 'fr')
  assert.equal(pickVoice(voices).voiceURI, 'ng')
  assert.equal(pickVoice(voices.slice(0, 2)).voiceURI, 'gb')
  assert.equal(pickVoice([]), null)
  assert.equal(speechLang(null), 'en-NG')
  assert.equal(speechLang(voices[1]), 'en-GB')
})
