import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readTypingHistory } from '../electron/typing-history.mjs'
import { appendKeySession, keyText } from '../src/data/typingKeys.mjs'
import { contentRows, filterRows } from '../src/data/contentRows.mjs'
const event = (sequence, overrides = {}) => ({
  id: `key-${sequence}`,
  draftId: 'draft1',
  fieldId: 'field1',
  atMs: Date.parse('2026-12-12T01:00:00Z') + sequence,
  sequence,
  sessionId: 'session1',
  keyCode: 0,
  key: 'a',
  modifiers: [],
  repeat: false,
  appName: 'Fixture Editor',
  windowTitle: 'Unsent draft',
  ...overrides,
})
test('key sessions retain all keys without Enter, including deletion, shortcuts, repeats, and hydration races', () => {
  const events = [
    event(1),
    event(2, { keyCode: 51, key: '\u007f' }),
    event(3, { keyCode: 8, key: 'c', modifiers: ['command'] }),
    event(4, { key: '🙂', repeat: true }),
  ]
  let sessions = events.reduce(appendKeySession, [])
  assert.equal(sessions[0].keyCount, 4)
  assert.match(sessions[0].text, /a.*Backspace.*⌘c.*🙂/)
  assert.equal(appendKeySession(sessions, events[0]), sessions)
  assert.equal(appendKeySession(sessions, events[3]), sessions)
  assert.equal(keyText(event(5, { keyCode: 36, key: '\r' })), ' [Enter] ')
  sessions = appendKeySession(sessions, event(5, { draftId: 'draft2' }))
  assert.equal(sessions.length, 2)
})
test('history is day-specific, paginated, readable after restart, and never invents a key for observed snapshots', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-key-history-'))
  try {
    const rows = Array.from({ length: 205 }, (_, index) => {
      const key = event(
        index + 1,
        index === 204 ? { keyCode: 51, key: '\u007f' } : {},
      )
      return {
        event_id: key.id,
        event_type: 'keydown',
        version: 'v4-native-keys',
        event_value: JSON.stringify(key),
        event_time: new Date(key.atMs).toISOString(),
        sequence: key.sequence,
        session_id: key.sessionId,
      }
    })
    rows.push({ event_type: 'observed', element_text: 'Never a keystroke' })
    fs.writeFileSync(
      path.join(directory, 'traces-2026-12-12.jsonl'),
      rows.map((row) => JSON.stringify(row)).join('\n') + '\n',
    )
    const initial = await readTypingHistory(directory, '2026-12-12')
    assert.equal(initial.sessions.length, 1)
    assert.equal(initial.sessions[0].keyCount, 205)
    assert.equal(
      (await readTypingHistory(directory, '2026-12-12', 'draft1', 100)).keys
        .length,
      100,
    )
    const last = await readTypingHistory(directory, '2026-12-12', 'draft1', 200)
    assert.equal(last.total, 205)
    assert.equal(last.keys.length, 5)
    assert.equal(last.keys[0].sequence, 201)
    const deletions = await readTypingHistory(
      directory,
      '2026-12-12',
      'draft1',
      0,
      'Backspace',
    )
    assert.equal(deletions.total, 1)
    assert.equal(deletions.keys[0].keyCode, 51)
    assert.equal(
      (await readTypingHistory(directory, '2026-12-12', 'draft1', 0, 'missing'))
        .total,
      0,
    )
    assert.equal(
      (await readTypingHistory(directory, '2026-12-11')).sessions.length,
      0,
    )
    await assert.rejects(readTypingHistory(directory, '../escape'), /Invalid/)
    await assert.rejects(
      readTypingHistory(directory, '2026-12-12', 'draft1', -1),
      /Invalid/,
    )
    fs.appendFileSync(
      path.join(directory, 'traces-2026-12-12.jsonl'),
      '{partial',
    )
    await assert.rejects(
      readTypingHistory(directory, '2026-12-12'),
      /incomplete or damaged/,
    )
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
test('search includes keys beyond the shortened transcript preview', () => {
  let sessions = []
  for (let i = 1; i <= 16001; i++)
    sessions = appendKeySession(sessions, event(i))
  sessions = appendKeySession(sessions, event(16002, { key: 'needle' }))
  assert.equal(sessions[0].text.length, 16000)
  assert.equal(sessions[0].transcriptTruncated, true)
  assert.equal(
    filterRows(contentRows([], [], sessions), { query: 'needle' }).length,
    1,
  )
})
test('My typing excludes scraped prompts; journal totals repair historical counters and raw-only drafts remain visible', () => {
  const keys = [event(1), event(2)].reduce(appendKeySession, [])
  const chunks = [
    {
      id: 'typed-draft1',
      typingSessionId: 'draft1',
      captureMethod: 'typing',
      label: 'own',
      text: 'saved text',
      keyCount: 0,
    },
    {
      id: 'chat',
      captureMethod: 'conversation',
      label: 'user_message',
      text: 'scraped prompt',
    },
    {
      id: 'observed',
      captureMethod: 'app_text',
      label: 'observed',
      text: 'hidden',
    },
  ]
  const rows = contentRows(chunks, [], keys)
  assert.equal(filterRows(rows).length, 1)
  assert.equal(filterRows(rows)[0].chunk.keyCount, 2)
  assert.equal(filterRows(rows)[0].chunk.text, 'saved text')
  assert.equal(filterRows(rows, { query: 'missing' }).length, 0)
  assert.equal(filterRows(rows, { query: 'saved' }).length, 0)
  assert.equal(filterRows(rows, { query: 'aa' }).length, 1)
  const raw = contentRows([], [], keys)
  assert.equal(filterRows(raw, { app: 'Fixture Editor' }).length, 1)
  assert.equal(filterRows(raw, { app: 'Another app' }).length, 0)
  assert.equal(filterRows(raw)[0].chunk.captureMode, 'keyboard')
})
