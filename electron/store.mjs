import { app } from 'electron'
import path from 'node:path'
import {
  loadSessionFile,
  localDay,
  persistDailySession,
  listArchivedDays,
  readArchivedDay,
} from './daily-logs.mjs'
const directory = () => app.getPath('userData')
const storePath = () => path.join(directory(), 'session-store.json')
function emptyStore() {
  return {
    version: 1,
    dayKey: localDay(),
    sessionStartedMs: null,
    trackingOn: false,
    capturePreferences: null,
    clipboardEvents: [],
    activityEvents: [],
    contentChunks: [],
    savedAt: null,
  }
}
export function loadSessionStore() {
  const { session: raw, recovered } = loadSessionFile(storePath())
  if (!raw) return { ...emptyStore(), recovered }
  const snapshot = { ...emptyStore(), ...raw }
  for (const field of ['activityEvents', 'clipboardEvents', 'contentChunks']) {
    if (!Array.isArray(snapshot[field])) snapshot[field] = []
  }
  if (!raw.dayKey)
    snapshot.dayKey = Number.isFinite(raw.savedAt)
      ? localDay(raw.savedAt)
      : localDay()
  const result = saveSessionStore(snapshot)
  return { ...(result.session ?? snapshot), saveFailed: !result.ok }
}
export function saveSessionStore(data) {
  try {
    const session = persistDailySession(directory(), data)
    return { ok: true, session }
  } catch (error) {
    return { ok: false, error: String(error) }
  }
}
export function listLogDays() {
  return listArchivedDays(directory())
}
export function loadLogDay(dayKey) {
  return readArchivedDay(directory(), dayKey)
}
