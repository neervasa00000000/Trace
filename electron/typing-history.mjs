import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { appendKeySession, keyLabel } from '../src/data/typingKeys.mjs'
export async function readTypingHistory(
  directory,
  dayKey,
  draftId,
  offset = 0,
  keyQuery = '',
) {
  if (
    typeof dayKey !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dayKey) ||
    (draftId !== undefined &&
      (typeof draftId !== 'string' || draftId.length > 256)) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    typeof keyQuery !== 'string' ||
    keyQuery.length > 256
  )
    throw new Error('Invalid typing history request.')
  const search = keyQuery.trim().toLocaleLowerCase()
  const file = path.join(directory, `traces-${dayKey}.jsonl`)
  if (!fs.existsSync(file)) return { sessions: [], keys: [], total: 0, offset }
  const lines = readline.createInterface({
    input: fs.createReadStream(file),
    crlfDelay: Infinity,
  })
  let sessions = []
  const keys = []
  let total = 0
  try {
    for await (const line of lines) {
      if (!line.trim()) continue
      let row
      try {
        row = JSON.parse(line)
      } catch {
        throw new Error(
          'Typing history contains an incomplete or damaged record. Retry after recording settles.',
        )
      }
      if (row.event_type !== 'keydown' || row.version !== 'v4-native-keys')
        continue
      let value
      try {
        value = JSON.parse(row.event_value)
      } catch {
        throw new Error('Typing key metadata is unreadable.')
      }
      if (
        typeof value.draftId !== 'string' ||
        !Number.isFinite(Date.parse(row.event_time))
      )
        continue
      const event = {
        ...value,
        id: row.event_id,
        atMs: Date.parse(row.event_time),
        sequence: row.sequence,
        sessionId: row.session_id,
      }
      if (draftId === undefined) sessions = appendKeySession(sessions, event)
      else if (value.draftId === draftId) {
        if (search && !keyLabel(event).toLocaleLowerCase().includes(search))
          continue
        if (total >= offset && keys.length < 100) keys.push(event)
        total++
      }
    }
  } finally {
    lines.close()
  }
  return { sessions, keys, total, offset }
}
