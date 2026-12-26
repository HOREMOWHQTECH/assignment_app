import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

function read(rel) {
  return readFileSync(join(root, rel), 'utf8')
}

function sourceFiles(dir) {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const rel = join(dir, name)
    return statSync(join(root, rel)).isDirectory() ? sourceFiles(rel) : [rel]
  })
}

// Chris: install prompt must be the standard browser PWA prompt, not a
// custom banner/modal. That means nothing may intercept
// beforeinstallprompt (preventDefault suppresses Chrome's own prompt)
// and no custom install UI may render.
test('no custom install prompt: beforeinstallprompt is never intercepted', () => {
  assert.equal(existsSync(join(root, 'src/components/InstallPrompt.jsx')), false)
  for (const rel of sourceFiles('src')) {
    const code = read(rel)
    assert.ok(!/addEventListener\(\s*['"]beforeinstallprompt/.test(code), `${rel} intercepts beforeinstallprompt`)
    assert.ok(!code.includes('InstallPrompt'), `${rel} references the custom InstallPrompt`)
    assert.ok(!code.includes('horemow-install-dismissed'), `${rel} keeps custom-prompt state`)
    assert.ok(!/Install HOREMOW app|Add to Home Screen/.test(code), `${rel} renders custom install UI`)
  }
})

// Without a custom prompt, installability rests entirely on the standard
// criteria: linked manifest with name/icons/start_url/display, real icon
// files at the declared sizes, and a registered service worker with a
// fetch handler.
test('manifest meets standard installability criteria', () => {
  const html = read('index.html')
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/)

  const manifest = JSON.parse(read('public/manifest.webmanifest'))
  assert.ok(manifest.name && manifest.short_name)
  assert.equal(manifest.start_url, '/')
  assert.equal(manifest.scope, '/')
  assert.equal(manifest.display, 'standalone')

  const sizes = new Set(manifest.icons.map((icon) => icon.sizes))
  assert.ok(sizes.has('192x192'), '192px icon declared')
  assert.ok(sizes.has('512x512'), '512px icon declared')
  for (const icon of manifest.icons) {
    const file = join(root, 'public', icon.src)
    assert.ok(existsSync(file), `${icon.src} exists`)
    const png = readFileSync(file)
    const [declared] = icon.sizes.split('x').map(Number)
    assert.equal(png.readUInt32BE(16), declared, `${icon.src} width matches ${icon.sizes}`)
    assert.equal(png.readUInt32BE(20), declared, `${icon.src} height matches ${icon.sizes}`)
  }
})

test('service worker registers and handles fetch (installability + offline shell)', () => {
  assert.match(read('src/main.jsx'), /navigator\.serviceWorker\.register\(`\/sw\.js/)
  const sw = read('public/sw.js')
  assert.match(sw, /addEventListener\('fetch'/)
  assert.match(sw, /addEventListener\('install'/)
  assert.match(sw, /addEventListener\('activate'/)
})

// Chris: PWA icon must be the main HOREMOW logo (sidebar
// src/assets/horemow_logo.png), not the different logo.png the old
// committed icons were made from. Icons are generated from the main
// logo on every dev/build so they cannot drift again.
test('PWA icons are generated from the main HOREMOW logo', async () => {
  const { execFileSync } = await import('node:child_process')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const script = read('scripts/generate-pwa-icons.mjs')
  assert.ok(script.includes("src/assets/horemow_logo.png"), 'generator reads main logo')
  assert.ok(!script.includes("assets/logo.png'"), 'generator must not read the other logo')
  const pkg = JSON.parse(read('package.json'))
  assert.match(pkg.scripts.prebuild, /generate-pwa-icons/)
  assert.match(pkg.scripts.predev, /generate-pwa-icons/)

  const manifest = JSON.parse(read('public/manifest.webmanifest'))
  const maskable = manifest.icons.find((icon) => icon.purpose === 'maskable')
  assert.equal(maskable.src, '/icons/maskable-512.png')
  const html = read('index.html')
  assert.match(html, /apple-touch-icon" sizes="180x180" href="\/icons\/apple-touch-icon\.png"/)
  assert.match(html, /rel="icon" type="image\/png" sizes="32x32" href="\/icons\/favicon-32\.png"/)

  const out = mkdtempSync(join(tmpdir(), 'pwa-icons-'))
  execFileSync(process.execPath, [join(root, 'scripts/generate-pwa-icons.mjs')], {
    env: { ...process.env, PWA_ICON_OUT_DIR: out },
  })
  for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512],
    ['maskable-512.png', 512], ['apple-touch-icon.png', 180], ['favicon-32.png', 32]]) {
    const png = readFileSync(join(out, name))
    assert.equal(png.readUInt32BE(16), size, `${name} width`)
    assert.equal(png.readUInt32BE(20), size, `${name} height`)
  }
})
