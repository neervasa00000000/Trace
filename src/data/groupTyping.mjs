function continuesPassage(previous, next) {
  if (!previous.trim()) return false
  if (previous === next.baseText || previous === next.originalText) return true
  const text = next.text
  const shorter = Math.min(previous.length, text.length)
  if (shorter < 80) return false
  let prefix = 0
  while (prefix < shorter && previous[prefix] === text[prefix]) prefix++
  let suffix = 0
  while (
    suffix < shorter - prefix &&
    previous[previous.length - suffix - 1] === text[text.length - suffix - 1]
  )
    suffix++
  return prefix + suffix >= 0.75 * Math.max(previous.length, text.length)
}
export function groupTyping(chunks) {
  const rows = []
  const lastByDocument = new Map()
  const ordered = [...chunks]
    .reverse()
    .sort((a, b) => (a.atMs ?? 0) - (b.atMs ?? 0))
  for (const chunk of ordered) {
    if (
      chunk.label !== 'own' ||
      (chunk.captureMethod && chunk.captureMethod !== 'typing') ||
      !chunk.atMs ||
      !chunk.sourceApp ||
      !(chunk.sourceTitle || chunk.sourceUrl)
    ) {
      rows.push(chunk)
      continue
    }
    const key = JSON.stringify([
      chunk.sourceApp,
      chunk.sourceTitle ?? '',
      chunk.sourceUrl ?? '',
    ])
    const index = lastByDocument.get(key)
    if (index !== undefined) {
      const previous = rows[index]
      if (
        ((!previous.typingSessionId && !chunk.typingSessionId) ||
          previous.typingSessionId === chunk.typingSessionId) &&
        !previous.preserveOnClear &&
        continuesPassage(previous.text, chunk)
      ) {
        rows[index] = {
          ...chunk,
          id: previous.id,
          originalText:
            previous.originalText ?? previous.baseText ?? previous.text,
        }
        continue
      }
    }
    lastByDocument.set(key, rows.length)
    rows.push(chunk)
  }
  return rows
}
