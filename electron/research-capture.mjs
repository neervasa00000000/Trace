import { documentEdits } from './text-edits.mjs'
export function chunkResearchEvents(chunk, previous) {
  if (previous?.text === chunk.text) return []
  const context = {
    url: chunk.sourceUrl || null,
    event_state: chunk.text,
    version: 'v3-native-snapshot',
    page_type: chunk.conversationProvider ? 'AI' : null,
    event_time: new Date().toISOString(),
  }
  if (chunk.captureMethod === 'conversation')
    return [
      {
        ...context,
        event_type: chunk.label === 'ai_reply' ? 'ai_response' : 'user_query',
        author: chunk.label === 'ai_reply' ? 'assistant' : 'user',
        message: chunk.text,
      },
    ]
  if (chunk.captureMethod !== 'typing')
    return [{ ...context, event_type: 'observed', element_text: chunk.text }]
  const before = previous?.text ?? chunk.baseText
  if (typeof before !== 'string')
    return [{ ...context, event_type: 'input', event_value: 'snapshot' }]
  const { edits, precise } = documentEdits(before, chunk.text)
  if (!precise)
    return [
      {
        ...context,
        event_type: 'change',
        event_value: 'snapshot difference; exact range unavailable',
      },
    ]
  return edits.flatMap((edit) => [
    ...(edit.end > edit.start
      ? [
          {
            ...context,
            event_type: 'delete',
            event_value: before.slice(edit.start, edit.end),
            cursor_position: edit.start,
            end_position: edit.end,
          },
        ]
      : []),
    ...(edit.text
      ? [
          {
            ...context,
            event_type: 'insert',
            event_value: edit.text,
            cursor_position: edit.start,
            end_position: edit.start + edit.text.length,
          },
        ]
      : []),
  ])
}
