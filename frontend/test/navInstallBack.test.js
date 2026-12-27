import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('bottom nav mic is disabled and nav is five equal centred columns', () => {
  const nav = read('src/components/BottomNav.jsx')
  assert.match(nav, /disabled/)
  assert.doesNotMatch(nav, /horemow:voice/)
  const css = read('src/index.css')
  assert.match(css, /grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/)
  assert.match(css, /\.bottom-nav-mic:disabled/)
})

test('reader back returns to previous history entry, deep link falls back', () => {
  const reader = read('src/pages/BookReader.jsx')
  assert.match(reader, /window\.history\.state\.idx > 0\) navigate\(-1\)/)
  assert.match(reader, /else navigate\(to\)/)
})

test('drawer history entry preserves React Router state', () => {
  const shell = read('src/components/AppShell.jsx')
  assert.match(shell, /\.\.\.\(window\.history\.state \|\| \{\}\), horemowDrawer: true/)
})

test('PWA install prompt is enabled', () => {
  const prompt = read('src/components/InstallPrompt.jsx')
  assert.match(prompt, /beforeinstallprompt/)
  assert.match(prompt, /deferred\.prompt\(\)/)
  assert.match(prompt, /appinstalled/)
  const app = read('src/App.jsx')
  assert.match(app, /<InstallPrompt \/>/)
  const manifest = JSON.parse(read('public/manifest.webmanifest'))
  assert.equal(manifest.display, 'standalone')
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512'))
})
