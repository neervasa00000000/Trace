import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { buildSync } from 'esbuild'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
function load(entry) {
  const { outputFiles } = buildSync({
    entryPoints: [entry],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    jsx: 'automatic',
  })
  const module = { exports: {} }
  new Function('require', 'module', 'exports', outputFiles[0].text)(
    createRequire(import.meta.url),
    module,
    module.exports,
  )
  return module.exports
}
const { summarizeActivity, dedupeActivityEvents } = load('src/data/types.ts')
const { ContentTab, CapturedText } = load('src/components/ContentTab.tsx')
const { OverviewTab } = load('src/components/OverviewTab.tsx')
const event = (id, appName, atMs, dwellSec, title = appName) => ({
  id,
  appName,
  title,
  atMs,
  dwellSec,
  at: '10:00:00',
  detail: '',
  kind: 'app',
  active: false,
})
test('overview separates app switches from window changes and counts only recorded time', () => {
  const events = [
    event('c', 'Pages', 600000, 5),
    event('b', 'Safari', 20000, 10, 'Second tab'),
    event('a', 'Safari', 1000, 20, 'First tab'),
  ]
  const stats = summarizeActivity(events, 1000, 900000)
  assert.equal(stats.appSwitchCount, 1)
  assert.equal(stats.jumpCount, 2)
  assert.equal(stats.breakdown.totalDwellSec, 35)
  const html = renderToStaticMarkup(
    React.createElement(OverviewTab, {
      events,
      sessionStartedMs: 1000,
      trackingOn: false,
    }),
  )
  assert.match(html, /35s/)
  assert.match(html, /Recorded time/)
  assert.match(html, /App switches/)
})
test('zero-duration stays add no invented time and separate stays retain their dwell', () => {
  assert.equal(
    summarizeActivity([event('zero', 'Pages', 1, 0)], 1).breakdown
      .totalDwellSec,
    0,
  )
  const stays = [event('a', 'Pages', 1, 12), event('b', 'Pages', 50000, 8)]
  const collapsed = dedupeActivityEvents(stays)
  assert.equal(collapsed.length, 1)
  assert.equal(collapsed[0].dwellSec, 20)
  assert.equal(summarizeActivity(collapsed, 1).breakdown.totalDwellSec, 20)
  assert.equal(
    dedupeActivityEvents([stays[0], { ...stays[0], dwellSec: 15 }])[0].dwellSec,
    15,
  )
})
const chunk = (overrides = {}) => ({
  id: 'text-1',
  text: 'Latest paragraph',
  originalText: 'Original paragraph',
  label: 'observed',
  captureMethod: 'app_text',
  startedAt: '10:00:00',
  dwellSec: 0,
  sourceApp: 'TextEdit',
  ...overrides,
})
const content = (chunks) =>
  renderToStaticMarkup(
    React.createElement(ContentTab, {
      chunks,
      clips: [],
      trackingOn: false,
    }),
  )
test('typing and conversation revisions expose before/after views with semantic diffs', () => {
  for (const capture of [
    chunk({ label: 'own', captureMethod: 'typing' }),
    chunk({ label: 'ai_reply', captureMethod: 'conversation' }),
  ]) {
    const html = renderToStaticMarkup(
      React.createElement(CapturedText, {
        chunk: capture,
        dayKey: '2026-12-12',
      }),
    )
    assert.match(html, /First recorded text/)
    assert.match(html, /Latest text/)
    assert.match(html, /<ins /)
    assert.match(html, /<del /)
  }
  assert.doesNotMatch(
    content([chunk({ label: 'user_message', captureMethod: 'conversation' })]),
    />TYPED</,
  )
})
test('background observed text and Pages controls stay out of the content log and its filters', () => {
  const html = content([
    chunk({
      sourceApp: 'Pages',
      text: 'Document\nFont\nCharacter Styles\nBullets & Lists\nDrop Cap',
    }),
  ])
  assert.doesNotMatch(
    html,
    /Pages formatting|OBSERVED|Observed text|Character Styles/,
  )
  assert.match(html, /Use Record typing/)
  assert.doesNotMatch(html, /revision-summary/)
})
test('a sent prompt captured through typing and chat appears once under TYPED', () => {
  const html = content([
    chunk({
      id: 'draft',
      label: 'own',
      captureMethod: 'typing',
      originalText: undefined,
      sourceTitle: 'Chat',
      preserveOnClear: true,
    }),
    chunk({
      id: 'turn',
      label: 'user_message',
      captureMethod: 'conversation',
      originalText: undefined,
      sourceTitle: 'Chat',
    }),
  ])
  assert.equal(html.split('Latest paragraph').length - 1, 1)
  assert.equal(html.split('>TYPED<').length - 1, 1)
})
