const names = {
  36: 'Enter',
  76: 'Enter',
  51: 'Backspace',
  117: 'Delete',
  48: 'Tab',
  53: 'Escape',
  123: 'Left',
  124: 'Right',
  125: 'Down',
  126: 'Up',
  115: 'Home',
  119: 'End',
  116: 'Page Up',
  121: 'Page Down',
}
export function keyLabel(event) {
  const key =
    names[event.keyCode] ||
    (event.key === ' ' ? 'Space' : event.key || `Key ${event.keyCode}`)
  const modifiers = (event.modifiers || [])
    .map(
      (value) =>
        ({ command: '⌘', control: '⌃', option: '⌥', shift: '⇧' })[value] || '',
    )
    .join('')
  return modifiers + key + (event.repeat ? ' (repeat)' : '')
}
export function keyText(event) {
  if (
    (event.modifiers || []).some(
      (value) => value === 'command' || value === 'control',
    ) ||
    names[event.keyCode]
  )
    return ` [${keyLabel(event)}] `
  return event.key || ` [${keyLabel(event)}] `
}
export function appendKeySession(sessions, event) {
  const index = sessions.findIndex(
    (row) => row.typingSessionId === event.draftId,
  )
  const previous = sessions[index]
  if (
    previous &&
    previous.researchSessionId === event.sessionId &&
    previous.lastSequence >= event.sequence
  )
    return sessions
  const text = previous?.text || ''
  const added = keyText(event)
  const chunk = {
    ...previous,
    id: `typed-${event.draftId}`,
    typingSessionId: event.draftId,
    captureMethod: 'typing',
    captureMode: 'keyboard',
    label: 'own',
    text: text.length < 16000 ? (text + added).slice(0, 16000) : text,
    keyboardSearchText:
      (previous?.keyboardSearchText || previous?.text || '') + added,
    transcriptTruncated:
      text.length + added.length > 16000 ||
      previous?.transcriptTruncated === true,
    keyCount: (previous?.keyCount || 0) + 1,
    sourceApp: event.appName,
    sourceTitle: event.windowTitle,
    startedAt:
      previous?.startedAt ||
      new Date(event.atMs).toLocaleTimeString([], { hour12: false }),
    atMs: previous?.atMs ?? event.atMs,
    lastKeyAtMs: event.atMs,
    dwellSec: 0,
    researchSessionId: event.sessionId,
    lastSequence: event.sequence,
  }
  if (index < 0) return [chunk, ...sessions]
  const next = [...sessions]
  next[index] = chunk
  return next
}
