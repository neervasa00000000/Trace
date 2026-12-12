import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { localDay, writeSessionFile } from './daily-logs.mjs'
import { inPeriod, logColumns, logRows, revisionRows } from './log-export.mjs'
export const schemas = {
  profiles: ['id', 'email', 'full_name', 'avatar_url', 'updated_at', 'role'],
  sessions: [
    'id',
    'client_id',
    'user_id',
    'name',
    'started_at',
    'ended_at',
    'event_count',
    'capture_state',
    'upload_status',
    'urls',
    'created_at',
    'updated_at',
  ],
  traces: [
    'id',
    'created_at',
    'event_type',
    'user_id',
    'url',
    'page_type',
    'author',
    'message',
    'cursor_position',
    'end_position',
    'event_value',
    'tag_name',
    'element_text',
    'offset_x',
    'offset_y',
    'width',
    'height',
    'x_path',
    'container_id',
    'event_state',
    'event_id',
    'event_time',
    'version',
    'session_id',
    'sequence',
  ],
}
const types = new Set([
  'click',
  'insert',
  'delete',
  'user_query',
  'ai_response',
  'navigate',
  'focus',
  'copy',
  'paste',
  'cut',
  'spellcheck',
  'change',
  'session start',
  'session end',
  'keydown',
  'input',
  'undo',
  'redo',
  'google-docs-edit',
  'observed',
])
const iso = (time) => new Date(time).toISOString()
const read = (file, fallback) =>
  fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback
const numeric = new Set([
  'cursor_position',
  'end_position',
  'offset_x',
  'offset_y',
  'width',
  'height',
])
export function normalizeTrace(event) {
  if (!event || !types.has(event.event_type))
    throw new Error('Unsupported research event')
  const row = Object.fromEntries(schemas.traces.map((key) => [key, null]))
  for (const key of schemas.traces) {
    if (numeric.has(key))
      row[key] =
        Number.isFinite(event[key]) && event[key] >= 0 ? event[key] : null
    else if (typeof event[key] === 'string')
      row[key] = event[key].slice(0, 32768)
  }
  return row
}
export function toCsv(rows, columns) {
  const cell = (value) => {
    let text =
      value == null
        ? ''
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value)
    if (/^[\s]*[=+@-]/.test(text)) text = "'" + text
    return '"' + text.replaceAll('"', '""') + '"'
  }
  return (
    [
      columns.map(cell).join(','),
      ...rows.map((row) => columns.map((key) => cell(row[key])).join(',')),
    ].join('\r\n') + '\r\n'
  )
}
export class ResearchStore {
  constructor(directory, now = Date.now) {
    this.directory = directory
    this.now = now
    this.current = null
    this.seen = new Set()
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
    this.profiles = read(path.join(directory, 'profiles.json'), [])
    this.sessions = read(path.join(directory, 'sessions.json'), [])
    if (!Array.isArray(this.profiles) || !Array.isArray(this.sessions))
      throw new Error(
        'Invalid research metadata. Existing files have been preserved.',
      )
    if (!this.profiles.length) {
      this.profiles.push({
        id: randomUUID(),
        email: null,
        full_name: null,
        avatar_url: null,
        updated_at: iso(now()),
        role: 'participant',
      })
      this.saveProfiles()
    }
    const counts = new Map()
    for (const row of this.rows()) {
      const count = counts.get(row.session_id) || {
        count: 0,
        sequence: 0,
        urls: new Set(),
      }
      count.count++
      count.sequence = Math.max(count.sequence, row.sequence || 0)
      if (row.url) count.urls.add(row.url)
      counts.set(row.session_id, count)
      if (row.event_id) this.remember(row.event_id)
    }
    for (const session of this.sessions) {
      const count = counts.get(session.client_id)
      session.event_count = count?.count || 0
      session.urls = [...(count?.urls || [])]
      if (!session.ended_at) {
        session.ended_at = session.updated_at
        session.capture_state = 'interrupted'
      }
    }
    this.saveSessions()
  }
  saveProfiles() {
    writeSessionFile(path.join(this.directory, 'profiles.json'), this.profiles)
  }
  saveSessions() {
    writeSessionFile(path.join(this.directory, 'sessions.json'), this.sessions)
  }
  remember(id) {
    this.seen.add(id)
    if (this.seen.size > 50000)
      this.seen.delete(this.seen.values().next().value)
  }
  updateProfile(values) {
    const profile = this.profiles[0]
    const changes = {}
    for (const key of ['email', 'full_name', 'avatar_url']) {
      if (key in values) {
        if (values[key] !== null && typeof values[key] !== 'string')
          throw new Error('Invalid participant detail')
        changes[key] = values[key]?.trim().slice(0, 2048) || null
      }
    }
    const updated = { ...profile, ...changes, updated_at: iso(this.now()) }
    const profiles = [updated, ...this.profiles.slice(1)]
    writeSessionFile(path.join(this.directory, 'profiles.json'), profiles)
    this.profiles = profiles
    return updated
  }
  *rows() {
    for (const name of fs
      .readdirSync(this.directory)
      .filter((name) => /^traces-\d{4}-\d{2}-\d{2}\.jsonl$/.test(name))
      .sort()) {
      const file = path.join(this.directory, name)
      const text = fs.readFileSync(file, 'utf8')
      const lines = text.split('\n')
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i]) continue
        let parsed
        try {
          parsed = JSON.parse(lines[i])
        } catch {
          if (i !== lines.length - 1 || text.endsWith('\n'))
            throw new Error(`Damaged research journal: ${name}`)
          fs.writeFileSync(file + '.incomplete-' + this.now(), lines[i], {
            mode: 0o600,
          })
          fs.truncateSync(
            file,
            Buffer.byteLength(lines.slice(0, i).join('\n') + (i ? '\n' : '')),
          )
        }
        if (parsed) {
          if (i === lines.length - 1 && !text.endsWith('\n'))
            fs.appendFileSync(file, '\n')
          yield parsed
        }
      }
    }
  }
  start() {
    if (
      this.current &&
      localDay(Date.parse(this.current.started_at)) === localDay(this.now())
    )
      return
    if (this.current) this.end('day boundary')
    const time = iso(this.now())
    this.current = {
      id: randomUUID(),
      client_id: randomUUID(),
      user_id: this.profiles[0].id,
      name: null,
      started_at: time,
      ended_at: null,
      event_count: 0,
      capture_state: 'recording',
      upload_status: 'local_only',
      urls: [],
      created_at: time,
      updated_at: time,
    }
    this.sessions.push(this.current)
    this.saveSessions()
    this.append({ event_type: 'session start' })
  }
  end(reason = 'paused') {
    if (!this.current) return
    this.append({ event_type: 'session end', event_value: reason })
    this.current.ended_at = iso(this.now())
    this.current.updated_at = this.current.ended_at
    this.current.capture_state = reason === 'paused' ? 'paused' : 'ended'
    this.saveSessions()
    this.current = null
  }
  record(event) {
    const normalized = normalizeTrace(event)
    if (normalized.event_id && this.seen.has(normalized.event_id)) return null
    this.start()
    return this.append(normalized)
  }
  append(event) {
    const row = normalizeTrace(event)
    const session = this.current
    const time = iso(this.now())
    Object.assign(row, {
      id: randomUUID(),
      created_at: time,
      user_id: session.user_id,
      session_id: session.client_id,
      sequence: session.event_count + 1,
      event_time:
        row.event_time && Number.isFinite(Date.parse(row.event_time))
          ? row.event_time
          : time,
      event_id: row.event_id || randomUUID(),
      version: row.version || 'v3-native',
    })
    fs.appendFileSync(
      path.join(this.directory, `traces-${localDay(this.now())}.jsonl`),
      JSON.stringify(row) + '\n',
      { mode: 0o600, flush: true },
    )
    this.remember(row.event_id)
    session.event_count++
    session.updated_at = time
    if (row.url && !session.urls.includes(row.url)) session.urls.push(row.url)
    this.saveSessions()
    return row
  }
  export(directory, period = {}, days = []) {
    return exportSavedRecords(this, directory, period, days)
  }
  status() {
    return {
      profile: this.profiles[0],
      sessions: this.sessions.length,
      events: this.sessions.reduce((sum, s) => sum + s.event_count, 0),
      active: Boolean(this.current),
      uploadStatus: 'local_only',
    }
  }
}
export function exportSavedRecords(store, directory, period = {}, days = []) {
  fs.mkdirSync(directory, { mode: 0o700 })
  try {
    const write = (name, columns, rows) => {
      const file = path.join(directory, name + '_rows.csv')
      const header = toCsv([], columns)
      fs.writeFileSync(file, header, { mode: 0o600 })
      let count = 0
      for (const row of rows) {
        fs.appendFileSync(file, toCsv([row], columns).slice(header.length))
        count++
      }
      return count
    }
    const sessionIds = new Set()
    function* selectedTraces() {
      for (const row of store.rows()) {
        if (
          !inPeriod(
            localDay(Date.parse(row.event_time || row.created_at)),
            period,
          )
        )
          continue
        sessionIds.add(row.session_id)
        yield row
      }
    }
    const traces = write('traces', schemas.traces, selectedTraces())
    const sessions = store.sessions.filter(
      (s) =>
        sessionIds.has(s.client_id) ||
        inPeriod(localDay(Date.parse(s.started_at)), period),
    )
    const userIds = new Set(sessions.map((s) => s.user_id))
    const profiles = store.profiles.filter(
      (p) => !period.start || userIds.has(p.id),
    )
    write('sessions', schemas.sessions, sessions)
    write('profiles', schemas.profiles, profiles)
    const logFile = path.join(directory, 'logs_rows.csv')
    const revisionFile = path.join(directory, 'revisions_rows.csv')
    const header = toCsv([], logColumns)
    for (const file of [logFile, revisionFile])
      fs.writeFileSync(file, header, { mode: 0o600 })
    let logs = 0,
      revisions = 0
    for (const day of days) {
      if (!inPeriod(day.dayKey, period)) continue
      for (const row of logRows(day)) {
        fs.appendFileSync(
          logFile,
          toCsv([row], logColumns).slice(header.length),
        )
        logs++
      }
      for (const row of revisionRows(day)) {
        fs.appendFileSync(
          revisionFile,
          toCsv([row], logColumns).slice(header.length),
        )
        revisions++
      }
    }
    return {
      profiles: profiles.length,
      sessions: sessions.length,
      traces,
      logs,
      revisions,
    }
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true })
    throw error
  }
}
