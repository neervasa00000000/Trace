import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  loadSessionFile,
  localDay,
  listArchivedDays,
  persistDailySession,
  readArchivedDay,
} from '../electron/daily-logs.mjs'
test('migration retains every row by local day and repeated migration does not duplicate archives', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-days-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const yesterday = new Date(2026, 10, 11, 23, 59).getTime()
  const today = new Date(2026, 10, 12, 0, 1).getTime()
  const session = {
    sessionStartedMs: yesterday,
    savedAt: yesterday,
    trackingOn: true,
    capturePreferences: { typing: true, appText: true },
    activityEvents: [{ id: 'focus-1', atMs: yesterday, active: true }],
    clipboardEvents: [{ id: 'copy-1', atMs: yesterday }],
    contentChunks: [
      { id: 'new', atMs: today },
      ...Array.from({ length: 350 }, (_, i) => ({
        id: 'old-' + i,
        atMs: yesterday,
      })),
      { id: 'legacy' },
    ],
  }
  const live = persistDailySession(directory, session, localDay(today))
  persistDailySession(directory, session, localDay(today))
  assert.deepEqual(
    live.contentChunks.map(({ id }) => id),
    ['new'],
  )
  assert.deepEqual(live.capturePreferences, session.capturePreferences)
  assert.deepEqual(listArchivedDays(directory), [localDay(yesterday)])
  const archived = readArchivedDay(directory, localDay(yesterday))
  assert.equal(archived.contentChunks.length, 351)
  assert.equal(archived.clipboardEvents[0].id, 'copy-1')
  assert.equal(archived.activityEvents[0].active, false)
  assert.equal(readArchivedDay(directory, '../../session-store'), null)
})
test('a malformed session is preserved before a fresh log is created', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-recovery-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'session-store.json')
  const original = '{"contentChunks":'
  fs.writeFileSync(file, original)
  assert.deepEqual(loadSessionFile(file), { session: null, recovered: true })
  assert.equal(fs.existsSync(file), false)
  const [backup] = fs.readdirSync(directory)
  assert.match(backup, /^session-store\.json\.unreadable-/)
  assert.equal(fs.readFileSync(path.join(directory, backup), 'utf8'), original)
})
