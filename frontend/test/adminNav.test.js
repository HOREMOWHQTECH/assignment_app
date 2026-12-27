import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const admin = readFileSync(new URL('../src/pages/Admin.jsx', import.meta.url), 'utf8')
const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')

test('Admin targets editor: every hook runs before the loading early-return', () => {
  const start = admin.indexOf('function Targets2027Editor')
  const editor = admin.slice(start, admin.indexOf('export default function Admin', start))
  const earlyReturn = editor.indexOf('if (!draft) return')
  assert.ok(earlyReturn > 0)
  const hooksAfterReturn = editor
    .slice(earlyReturn)
    .match(/\buse(State|Effect|Ref|Memo|Callback)\s*\(/g)
  assert.equal(hooksAfterReturn, null, 'hook after early return crashes Admin to blank')
  assert.match(editor.slice(0, earlyReturn), /useState\(\{\}\)/)
})

test('a page render crash shows Back/Reload, never a blank screen', () => {
  assert.match(app, /PageErrorBoundary/)
  assert.match(app, /getDerivedStateFromError/)
  assert.match(app, /Go back/)
  assert.match(app, /key=\{location\.pathname\}/)
})
