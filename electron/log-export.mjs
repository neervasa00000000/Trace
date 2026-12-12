import { localDay } from './daily-logs.mjs'
import { groupTyping } from '../src/data/groupTyping.mjs'
export function exportPeriod(selection = { mode: 'all' }, now = Date.now()) {
  const today = localDay(now)
  const { mode, start, end } = selection
  if (mode === 'all') return {}
  if (mode === 'fortnight') {
    const first = new Date(now)
    first.setDate(first.getDate() - 13)
    return { start: localDay(first), end: today }
  }
  const last = mode === 'day' ? start : mode === 'since' ? today : end
  const valid = (value) =>
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    localDay(new Date(value + 'T12:00:00')) === value
  if (
    !['day', 'since', 'range'].includes(mode) ||
    !valid(start) ||
    !valid(last) ||
    start > last ||
    last > today
  )
    throw new Error(
      'Choose valid dates up to today, with the start on or before the end.',
    )
  return { start, end: last }
}
export const inPeriod = (day, period) =>
  !period.start || (day >= period.start && day <= period.end)
export const logColumns = [
  'day',
  'time',
  'record_type',
  'id',
  'label',
  'source_app',
  'source_title',
  'source_url',
  'activity_detail',
  'source_copy_id',
  'destination_app',
  'destination_title',
  'destination_url',
  'text_before',
  'text_after',
  'dwell_seconds',
  'edit_elapsed_seconds',
  'saved_record_json',
]
function logRow(day, type, row) {
  return {
    day,
    time: row.at ?? row.startedAt,
    record_type: type,
    id: row.id,
    label:
      { own: 'typed', user_message: 'typed' }[row.provenance ?? row.label] ??
      row.provenance ??
      row.label ??
      row.kind,
    source_app: row.sourceApp ?? row.appName,
    source_title: row.sourceTitle ?? row.title,
    source_url: row.sourceUrl ?? row.url,
    activity_detail: row.detail,
    source_copy_id: row.sourceCopyId,
    dwell_seconds: row.dwellSec,
    destination_app: row.targetApp,
    destination_title: row.targetTitle,
    destination_url: row.targetUrl,
    text_before: row.originalText ?? row.baseText,
    text_after: row.text,
    edit_elapsed_seconds:
      Number.isFinite(row.editedAtMs) && Number.isFinite(row.atMs)
        ? (row.editedAtMs - row.atMs) / 1000
        : null,
    saved_record_json: JSON.stringify(row),
  }
}
export function* logRows(day) {
  for (const row of day.activityEvents || [])
    yield logRow(day.dayKey, 'activity', row)
  for (const row of day.clipboardEvents || [])
    yield logRow(day.dayKey, row.action, row)
  for (const row of day.contentChunks || [])
    yield logRow(day.dayKey, row.captureMethod || 'content', row)
}
export function* revisionRows(day) {
  const clips = day.clipboardEvents || []
  const clipIds = new Set(clips.map((row) => 'chunk-' + row.id))
  for (const row of clips)
    if (row.originalText !== undefined && row.originalText !== row.text)
      yield logRow(day.dayKey, row.action, row)
  for (const row of groupTyping(day.contentChunks || [])) {
    const before = row.originalText ?? row.baseText
    if (!clipIds.has(row.id) && before !== undefined && before !== row.text)
      yield logRow(day.dayKey, row.captureMethod || 'content', row)
  }
}
