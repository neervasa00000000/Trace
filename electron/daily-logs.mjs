import fs from 'node:fs'
import path from 'node:path'
const collections = ['activityEvents', 'clipboardEvents', 'contentChunks']
const datePattern = /^\d{4}-\d{2}-\d{2}$/
export function localDay(timestamp = Date.now()) {
  const date = new Date(timestamp)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}
export function writeSessionFile(file, session) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = file + '.tmp'
  fs.writeFileSync(temporary, JSON.stringify(session), {
    encoding: 'utf8',
    mode: 0o600,
  })
  fs.renameSync(temporary, file)
}
export function loadSessionFile(file) {
  let raw
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return { session: null, recovered: false }
    throw error
  }
  try {
    const session = JSON.parse(raw)
    if (
      !session ||
      typeof session !== 'object' ||
      Array.isArray(session) ||
      collections.some(
        (field) => field in session && !Array.isArray(session[field]),
      )
    ) {
      throw new Error('Invalid session format')
    }
    return { session, recovered: false }
  } catch {
    fs.renameSync(file, file + '.unreadable-' + Date.now())
    return { session: null, recovered: true }
  }
}
function readSessionFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}
function dayData(dayKey) {
  return {
    dayKey,
    sessionStartedMs: null,
    activityEvents: [],
    clipboardEvents: [],
    contentChunks: [],
  }
}
function timestampOf(row) {
  return typeof row.atMs === 'number' && Number.isFinite(row.atMs)
    ? row.atMs
    : null
}
export function splitDailyLogs(session, today) {
  const days = new Map([[today, dayData(today)]])
  const fallback = datePattern.test(session.dayKey || '')
    ? session.dayKey
    : Number.isFinite(session.savedAt)
      ? localDay(session.savedAt)
      : today
  for (const field of collections) {
    for (const row of session[field] || []) {
      if (!row || typeof row !== 'object') continue
      const time = timestampOf(row)
      const dayKey = time === null ? fallback : localDay(time)
      if (!days.has(dayKey)) days.set(dayKey, dayData(dayKey))
      const day = days.get(dayKey)
      day[field].push(
        field === 'activityEvents' ? { ...row, active: false } : row,
      )
      if (time !== null)
        day.sessionStartedMs = Math.min(day.sessionStartedMs ?? time, time)
    }
  }
  if (Number.isFinite(session.sessionStartedMs)) {
    const day = days.get(localDay(session.sessionStartedMs))
    if (day)
      day.sessionStartedMs = Math.min(
        day.sessionStartedMs ?? session.sessionStartedMs,
        session.sessionStartedMs,
      )
  }
  return days
}
export function readArchivedDay(directory, dayKey) {
  if (typeof dayKey !== 'string' || !datePattern.test(dayKey)) return null
  return readSessionFile(path.join(directory, 'daily-logs', dayKey + '.json'))
}
export function listArchivedDays(directory) {
  try {
    return fs
      .readdirSync(path.join(directory, 'daily-logs'))
      .filter(
        (name) => name.endsWith('.json') && datePattern.test(name.slice(0, -5)),
      )
      .map((name) => name.slice(0, -5))
      .sort()
      .reverse()
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}
export function persistDailySession(directory, session, today = localDay()) {
  const days = splitDailyLogs(session, today)
  for (const [dayKey, day] of days) {
    if (dayKey === today) continue
    const previous = readArchivedDay(directory, dayKey)
    if (previous) {
      for (const field of collections) {
        const currentIds = new Set(
          day[field].map((row) => row.id).filter(Boolean),
        )
        day[field] = [
          ...day[field],
          ...(previous[field] || []).filter((row) => !currentIds.has(row.id)),
        ].sort((a, b) => (timestampOf(b) ?? 0) - (timestampOf(a) ?? 0))
      }
      if (Number.isFinite(previous.sessionStartedMs)) {
        day.sessionStartedMs = Math.min(
          day.sessionStartedMs ?? previous.sessionStartedMs,
          previous.sessionStartedMs,
        )
      }
    }
    writeSessionFile(path.join(directory, 'daily-logs', dayKey + '.json'), day)
  }
  const live = { ...session, ...days.get(today), savedAt: Date.now() }
  writeSessionFile(path.join(directory, 'session-store.json'), live)
  return live
}
