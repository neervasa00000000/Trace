import { groupTyping } from './groupTyping.mjs'
export function contentRows(chunks, clips, keySessions = []) {
  const summaries = new Map(
    keySessions.map((row) => [row.typingSessionId, row]),
  )
  const merged = chunks.map((chunk) => {
    const keys = summaries.get(chunk.typingSessionId)
    if (!keys) return chunk
    summaries.delete(chunk.typingSessionId)
    return {
      ...chunk,
      sourceApp: chunk.sourceApp || keys.sourceApp,
      sourceTitle: chunk.sourceTitle || keys.sourceTitle,
      keyCount: keys.keyCount,
      keyboardText: keys.text,
      keyboardSearchText: keys.keyboardSearchText,
      lastKeyAtMs: keys.lastKeyAtMs,
      transcriptTruncated: keys.transcriptTruncated,
    }
  })
  merged.push(...summaries.values())
  const typed = merged.filter((row) => row.captureMethod === 'typing')
  const visible = groupTyping(
    merged.filter(
      (chunk) =>
        chunk.label !== 'observed' &&
        chunk.captureMethod !== 'app_text' &&
        !(
          chunk.label === 'user_message' &&
          typed.some(
            (draft) =>
              draft.text.trim() === chunk.text.trim() &&
              draft.sourceApp === chunk.sourceApp &&
              ((draft.sourceUrl && draft.sourceUrl === chunk.sourceUrl) ||
                (draft.sourceTitle && draft.sourceTitle === chunk.sourceTitle)),
          )
        ),
    ),
  )
  const clipIds = new Set(clips.map((event) => `chunk-${event.id}`))
  return [
    ...clips.map((event) => ({ type: 'clipboard', event })),
    ...visible
      .filter((chunk) => !clipIds.has(chunk.id))
      .map((chunk) => ({ type: 'text', chunk })),
  ]
}
export function rowApps(row) {
  return row.type === 'clipboard'
    ? [row.event.sourceApp, row.event.targetApp].filter(Boolean)
    : [row.chunk.sourceApp || 'Unknown app']
}
export function filterRows(
  rows,
  { filter = 'typed', app = '', query = '' } = {},
) {
  const search = query.trim().toLocaleLowerCase()
  const linked = new Set(
    rows
      .filter((row) => row.type === 'clipboard' && row.event.action === 'paste')
      .map((row) => row.event.sourceCopyId),
  )
  return rows
    .filter((row) => {
      const item = row.type === 'clipboard' ? row.event : row.chunk
      if (
        filter === 'typed' &&
        !(row.type === 'text' && row.chunk.captureMethod === 'typing')
      )
        return false
      if (
        filter === 'ai' &&
        !(row.type === 'text' && row.chunk.label === 'ai_reply')
      )
        return false
      if (filter === 'clipboard' && row.type !== 'clipboard') return false
      if (
        filter === 'all' &&
        row.type === 'clipboard' &&
        row.event.action === 'copy' &&
        linked.has(row.event.id)
      )
        return false
      if (app && !rowApps(row).includes(app)) return false
      const text =
        filter === 'typed'
          ? [item.keyboardSearchText ?? item.keyboardText ?? item.text]
          : [
              item.text,
              item.originalText,
              item.baseText,
              item.keyboardSearchText,
              item.keyboardText,
            ]
      if (
        search &&
        ![
          ...text,
          item.sourceApp,
          item.sourceTitle,
          item.sourceUrl,
          item.targetApp,
          item.targetTitle,
          item.targetUrl,
        ]
          .filter(Boolean)
          .join('\n')
          .toLocaleLowerCase()
          .includes(search)
      )
        return false
      return true
    })
    .sort((a, b) => {
      const time = (row) =>
        row.type === 'clipboard'
          ? row.event.atMs
          : (row.chunk.lastKeyAtMs ?? row.chunk.atMs ?? 0)
      return time(b) - time(a)
    })
}
