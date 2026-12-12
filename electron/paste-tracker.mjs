import { documentEdits } from './text-edits.mjs'
export class PasteTracker {
  fields = new Map()
  pastes = new Map()
  clear() {
    this.fields.clear()
    this.pastes.clear()
  }
  forgetField(fieldId) {
    this.fields.delete(fieldId)
    const updates = []
    for (const [id, paste] of this.pastes)
      if (paste.fieldId === fieldId) {
        this.pastes.delete(id)
        updates.push({ eventId: id, trackingLost: true })
      }
    return updates
  }
  hasField(id) {
    return [...this.pastes.values()].some((paste) => paste.fieldId === id)
  }
  track({ eventId, fieldId, documentText, pastedText, selectionLocation }) {
    if (
      !fieldId ||
      typeof documentText !== 'string' ||
      documentText.length > 32768 ||
      !pastedText
    )
      return { tracked: false, updates: [] }
    const updates = this.observe(fieldId, documentText, false)
    if (this.pastes.has(eventId)) return { tracked: true, updates }
    let start =
      typeof selectionLocation === 'number'
        ? selectionLocation - pastedText.length
        : -1
    if (
      start < 0 ||
      documentText.slice(start, start + pastedText.length) !== pastedText
    ) {
      start = documentText.indexOf(pastedText)
      if (start < 0 || documentText.indexOf(pastedText, start + 1) !== -1)
        return { tracked: false, updates }
    }
    this.pastes.set(eventId, {
      eventId,
      fieldId,
      start,
      end: start + pastedText.length,
      originalText: pastedText,
      text: pastedText,
    })
    while (this.pastes.size > 300)
      this.pastes.delete(this.pastes.keys().next().value)
    return { tracked: true, updates }
  }
  observe(fieldId, documentText, includeBoundaryEdits = true) {
    if (
      !fieldId ||
      typeof documentText !== 'string' ||
      documentText.length > 32768
    )
      return []
    const previous = this.fields.get(fieldId)
    this.fields.delete(fieldId)
    this.fields.set(fieldId, documentText)
    while (this.fields.size > 64) {
      const expired = this.fields.keys().next().value
      this.fields.delete(expired)
      for (const [id, paste] of this.pastes)
        if (paste.fieldId === expired) this.pastes.delete(id)
    }
    if (previous === undefined || previous === documentText) return []
    const { edits, precise } = documentEdits(previous, documentText)
    const spans = [...this.pastes.values()].filter(
      (paste) => paste.fieldId === fieldId,
    )
    if (
      includeBoundaryEdits &&
      spans.length === 1 &&
      previous.length &&
      spans[0].start === 0 &&
      spans[0].end === previous.length &&
      (documentText.startsWith(previous) || documentText.endsWith(previous))
    ) {
      const paste = spans[0]
      paste.end = documentText.length
      paste.text = documentText
      return [
        {
          eventId: paste.eventId,
          originalText: paste.originalText,
          text: documentText,
          edited: documentText !== paste.originalText,
        },
      ]
    }
    const lost = new Set()
    let offset = 0
    let currentDocument = previous
    for (const edit of edits) {
      let start = edit.start + offset,
        end = edit.end + offset
      if (
        !edit.text &&
        spans.some(
          (paste) =>
            start > paste.start && start < paste.end && end > paste.end,
        )
      ) {
        while (
          start > 0 &&
          spans.some((paste) => start > paste.start && end > paste.end) &&
          /\s/.test(currentDocument[start - 1]) &&
          currentDocument[start - 1] === currentDocument[end - 1]
        ) {
          start--
          end--
        }
      }
      const delta = edit.text.length - (end - start)
      for (const paste of spans) {
        if (lost.has(paste.eventId)) continue
        const insertion = start === end
        if (insertion && start === paste.start && paste.start !== paste.end) {
          paste.start += delta
          paste.end += delta
        } else if (
          end <= paste.start &&
          !(insertion && paste.start === paste.end && start === paste.start)
        ) {
          paste.start += delta
          paste.end += delta
        } else if (
          start >= paste.end &&
          !(insertion && paste.start === paste.end && start === paste.start)
        ) {
        } else if (!precise || start < paste.start || end > paste.end) {
          lost.add(paste.eventId)
        } else paste.end += delta
      }
      currentDocument =
        currentDocument.slice(0, start) + edit.text + currentDocument.slice(end)
      offset += delta
    }
    const updates = []
    for (const paste of spans) {
      if (lost.has(paste.eventId)) {
        this.pastes.delete(paste.eventId)
        updates.push({ eventId: paste.eventId, trackingLost: true })
        continue
      }
      const text = documentText.slice(paste.start, paste.end)
      if (text !== paste.text) {
        paste.text = text
        updates.push({
          eventId: paste.eventId,
          text,
          originalText: paste.originalText,
          edited: text !== paste.originalText,
        })
      }
    }
    return updates
  }
}
