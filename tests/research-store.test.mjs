import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  ResearchStore,
  schemas,
  normalizeTrace,
  toCsv,
} from '../electron/research-store.mjs'
import { chunkResearchEvents } from '../electron/research-capture.mjs'
function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-research-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  let now = new Date(2026, 10, 21, 12).getTime()
  return {
    directory,
    now: () => now,
    advance: (ms) => {
      now += ms
    },
  }
}
test('journal links profiles, sessions and traces and preserves every revision', (t) => {
  const f = fixture(t),
    store = new ResearchStore(f.directory, f.now)
  store.record({
    event_type: 'input',
    event_state: 'first',
    event_id: 'a',
    url: 'https://example.org',
  })
  store.record({ event_type: 'input', event_state: 'second', event_id: 'b' })
  assert.equal(store.record({ event_type: 'input', event_id: 'a' }), null)
  store.end()
  const rows = [...store.rows()],
    session = store.sessions[0]
  assert.deepEqual(
    rows.map((row) => row.sequence),
    [1, 2, 3, 4],
  )
  assert.equal(session.event_count, rows.length)
  assert.ok(
    rows.every(
      (row) =>
        row.session_id === session.client_id &&
        row.user_id === store.profiles[0].id,
    ),
  )
  assert.deepEqual(session.urls, ['https://example.org'])
  assert.deepEqual(
    rows.slice(1, 3).map((row) => row.event_state),
    ['first', 'second'],
  )
  assert.equal(session.upload_status, 'local_only')
  assert.equal(session.capture_state, 'paused')
  assert.ok(session.ended_at)
  assert.equal(store.profiles[0].email, null)
})
test('restart repairs counts, marks interrupted sessions and starts a fresh ordered session', (t) => {
  const f = fixture(t),
    first = new ResearchStore(f.directory, f.now)
  first.record({ event_type: 'paste', event_id: 'paste-1' })
  const stale = first.sessions.map((row) => ({ ...row, event_count: 0 }))
  fs.writeFileSync(
    path.join(f.directory, 'sessions.json'),
    JSON.stringify(stale),
  )
  const second = new ResearchStore(f.directory, f.now)
  assert.equal(second.sessions[0].event_count, 2)
  assert.equal(second.sessions[0].capture_state, 'interrupted')
  assert.equal(second.profiles[0].id, first.profiles[0].id)
  second.record({ event_type: 'copy', event_id: 'copy-2' })
  assert.equal(second.sessions.length, 2)
  assert.deepEqual(
    [...second.rows()].slice(-2).map((row) => row.sequence),
    [1, 2],
  )
})
test('midnight rotates sessions without losing events and keeps session links valid', (t) => {
  const f = fixture(t),
    store = new ResearchStore(f.directory, f.now)
  store.record({ event_type: 'copy' })
  f.advance(86400000)
  store.record({ event_type: 'paste' })
  assert.equal(store.sessions.length, 2)
  for (const session of store.sessions)
    assert.equal(
      [...store.rows()].filter((row) => row.session_id === session.client_id)
        .length,
      session.event_count,
    )
  assert.ok(store.sessions[0].ended_at)
})
test('interrupted tail is preserved and complete unterminated rows remain appendable', (t) => {
  const f = fixture(t),
    store = new ResearchStore(f.directory, f.now)
  store.record({ event_type: 'copy' })
  const file = path.join(
    f.directory,
    fs.readdirSync(f.directory).find((name) => name.endsWith('.jsonl')),
  )
  fs.appendFileSync(file, '{"incomplete":')
  const recovered = new ResearchStore(f.directory, f.now)
  assert.equal([...recovered.rows()].length, 2)
  assert.ok(
    fs.readdirSync(f.directory).some((name) => name.includes('.incomplete-')),
  )
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').trimEnd())
  const third = new ResearchStore(f.directory, f.now)
  third.record({ event_type: 'paste' })
  assert.equal([...third.rows()].length, 4)
})
test('malformed complete records fail without rewriting evidence', (t) => {
  const f = fixture(t)
  const file = path.join(f.directory, 'traces-2026-11-21.jsonl')
  fs.writeFileSync(file, '{broken}\n')
  assert.throws(
    () => new ResearchStore(f.directory, f.now),
    /Damaged research journal/,
  )
  assert.equal(fs.readFileSync(file, 'utf8'), '{broken}\n')
})
test('export preserves supplied schemas, quotes multiline content and neutralizes spreadsheet formulas', (t) => {
  const f = fixture(t),
    store = new ResearchStore(f.directory, f.now)
  store.record({
    event_type: 'copy',
    event_value: '=HYPERLINK("bad")\n"quoted", text',
  })
  const target = path.join(f.directory, 'export')
  const count = store.export(target)
  assert.equal(count.traces, 2)
  for (const [name, columns] of Object.entries(schemas)) {
    assert.equal(
      fs
        .readFileSync(path.join(target, name + '_rows.csv'), 'utf8')
        .split('\r\n')[0],
      toCsv([], columns).trimEnd(),
    )
  }
  assert.ok(
    fs
      .readFileSync(path.join(target, 'traces_rows.csv'), 'utf8')
      .includes("'=HYPERLINK"),
  )
  const row = normalizeTrace({
    event_type: 'click',
    width: -1,
    height: 10,
    cursor_position: 'bad',
  })
  assert.equal(row.width, null)
  assert.equal(row.cursor_position, null)
  assert.equal(row.height, 10)
})
test('native snapshots produce bounded UTF-16 differences without inventing an initial insert', () => {
  const chunk = { captureMethod: 'typing', text: '🙂 twelve interviews' }
  assert.equal(chunkResearchEvents(chunk)[0].event_type, 'input')
  const rows = chunkResearchEvents(chunk, { text: '🙂 ten interviews' })
  assert.ok(rows.some((row) => row.event_type === 'insert'))
  assert.ok(rows.some((row) => row.event_type === 'delete'))
  assert.ok(
    rows.every(
      (row) => row.version === 'v3-native-snapshot' && row.cursor_position >= 3,
    ),
  )
  assert.deepEqual(chunkResearchEvents(chunk, chunk), [])
  assert.equal(
    chunkResearchEvents({
      captureMethod: 'conversation',
      label: 'ai_reply',
      text: 'Reply',
    })[0].event_type,
    'ai_response',
  )
})
test('export failure removes partial output and preserves existing destinations', (t) => {
  const f = fixture(t),
    store = new ResearchStore(f.directory, f.now)
  const target = path.join(f.directory, 'export')
  fs.mkdirSync(target)
  fs.writeFileSync(path.join(target, 'profiles_rows.csv'), 'keep')
  assert.throws(() => store.export(target))
  assert.equal(
    fs.readFileSync(path.join(target, 'profiles_rows.csv'), 'utf8'),
    'keep',
  )
  store.rows = function* () {
    throw new Error('read failed')
  }
  const retry = path.join(f.directory, 'retry')
  assert.throws(() => store.export(retry), /read failed/)
  assert.equal(fs.existsSync(retry), false)
})
test('date presets are inclusive local calendar dates and reject invalid ranges', async () => {
  const { exportPeriod } = await import('../electron/log-export.mjs')
  const now = new Date(2026, 11, 5, 0, 15).getTime()
  assert.deepEqual(exportPeriod({ mode: 'fortnight' }, now), {
    start: '2026-11-22',
    end: '2026-12-05',
  })
  assert.deepEqual(exportPeriod({ mode: 'day', start: '2026-11-30' }, now), {
    start: '2026-11-30',
    end: '2026-11-30',
  })
  assert.deepEqual(exportPeriod({ mode: 'since', start: '2026-11-30' }, now), {
    start: '2026-11-30',
    end: '2026-12-05',
  })
  for (const start of ['2026-11-31', '2026-12-06', '', '2026-1-02'])
    assert.throws(() =>
      exportPeriod({ mode: 'range', start, end: '2026-12-05' }, now),
    )
})
test('export includes raw logs, grouped revisions, and only research rows for selected dates', (t) => {
  const f = fixture(t),
    store = new ResearchStore(f.directory, f.now)
  store.record({ event_type: 'copy', event_value: 'outside range' })
  store.end()
  f.advance(86400000)
  store.record({ event_type: 'paste', event_value: 'inside range' })
  const typed = {
    id: 't1',
    captureMethod: 'typing',
    label: 'own',
    sourceApp: 'Pages',
    sourceTitle: 'Essay',
    atMs: f.now(),
    originalText: 'ten',
    text: 'eleven',
  }
  const day = {
    dayKey: '2026-11-22',
    activityEvents: [{ id: 'focus', detail: 'Essay' }],
    clipboardEvents: [
      {
        id: 'p',
        action: 'paste',
        sourceCopyId: 'c',
        targetApp: 'Pages',
        originalText: 'before paste',
        text: 'after edit',
      },
    ],
    contentChunks: [
      {
        ...typed,
        id: 't2',
        atMs: typed.atMs + 1000,
        originalText: 'eleven',
        text: 'twelve',
      },
      typed,
      { id: 'chat', label: 'user_message', text: 'hello' },
    ],
  }
  const target = path.join(f.directory, 'export')
  const counts = store.export(target, { start: day.dayKey, end: day.dayKey }, [
    day,
    { ...day, dayKey: '2026-11-21' },
  ])
  assert.deepEqual(counts, {
    profiles: 1,
    sessions: 1,
    traces: 2,
    logs: 5,
    revisions: 2,
  })
  const readCsv = (name) =>
    fs.readFileSync(path.join(target, name + '_rows.csv'), 'utf8')
  assert.ok(!readCsv('traces').includes('outside range'))
  assert.ok(readCsv('revisions').includes('"ten","twelve"'))
  assert.ok(readCsv('revisions').includes('"before paste","after edit"'))
  assert.ok(readCsv('logs').includes('"chat","typed"'))
  assert.ok(!readCsv('logs').includes('2026-11-21'))
})
