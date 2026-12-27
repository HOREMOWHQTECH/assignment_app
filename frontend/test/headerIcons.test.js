import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const css = read('../src/index.css')
const pageActions = read('../src/components/PageActions.jsx')
const sidebar = read('../src/components/Sidebar.jsx')

test('header icons have no background chip', () => {
  const block = css.slice(css.indexOf('Header icons blend naturally'))
  for (const sel of ['.app-header-menu', '.page-actions .icon-btn', '.dash-main-icon-btn', '.reader-back', '.side-toggle']) {
    assert.ok(block.includes(sel), sel)
  }
  assert.match(block, /border: 0;\s+background: transparent;\s+box-shadow: none;/)
})

test('no profile icon in page header actions', () => {
  assert.doesNotMatch(pageActions, /UserMenu|um-btn|name="user"/)
  assert.match(pageActions, /Switch theme/)
})

test('no voice icon/button in sidebar', () => {
  assert.doesNotMatch(sidebar, /className="voice"|name="mic"|Voice AI Assistant/)
})
