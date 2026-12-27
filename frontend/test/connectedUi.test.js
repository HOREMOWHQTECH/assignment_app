import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
const block = css.slice(css.indexOf('connected, no-noise pages'))
assert.ok(block.length > 500, 'connected block present and last')
// No floating shadow cards on pages
for (const sel of ['.ui-card', '.commentaries-card', '.reader-page-area', '.reader-controls', '.dash-main-card'])
  assert.ok(block.includes(sel), sel + ' flattened')
assert.ok(block.includes('box-shadow: none'), 'shadows removed')
assert.ok(block.includes('border-radius: 0'), 'radii removed')
// Sections join with hairlines, gaps collapsed
assert.ok(block.includes('.ui-page > *'), 'page gaps collapsed')
assert.ok(block.includes('border-top: 1px solid var(--ui-border)'), 'hairline joins')
assert.ok(block.includes('.books-row + .books-row'), 'book rows divided, not boxed')
assert.ok(block.includes('.reader-actions'), 'reader actions connected')
console.log('connectedUi: all pass')
