import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diffText, documentEdits } from '../electron/text-edits.mjs'
import { PasteTracker } from '../electron/paste-tracker.mjs'
function track(
  tracker,
  documentText,
  pastedText,
  eventId = 'paste1',
  fieldId = 'field1',
  selectionLocation,
) {
  return tracker.track({
    eventId,
    fieldId,
    documentText,
    pastedText,
    selectionLocation,
  })
}
test('insertion inside pasted text updates its text and immutable original', () => {
  const tracker = new PasteTracker()
  assert.ok(track(tracker, 'Before blue cat after', 'blue cat').tracked)
  const [change] = tracker.observe('field1', 'Before blue small cat after')
  assert.equal(change.text, 'blue small cat')
  assert.equal(change.originalText, 'blue cat')
  assert.equal(change.edited, true)
})
test('edits before and after the paste shift its range without relabeling', () => {
  const tracker = new PasteTracker()
  track(tracker, 'Before blue cat after', 'blue cat')
  assert.deepEqual(
    tracker.observe('field1', 'A new prefix Before blue cat after'),
    [],
  )
  assert.deepEqual(
    tracker.observe('field1', 'A new prefix Before blue cat after tail'),
    [],
  )
  assert.equal(
    tracker.observe('field1', 'A new prefix Before red cat after tail')[0].text,
    'red cat',
  )
})
test('replacement, deletion and undo retain the paste baseline', () => {
  const tracker = new PasteTracker()
  track(tracker, 'x blue cat y', 'blue cat')
  assert.equal(tracker.observe('field1', 'x red cat y')[0].text, 'red cat')
  assert.equal(tracker.observe('field1', 'x red y')[0].text, 'red')
  assert.equal(tracker.observe('field1', 'x  y')[0].text, '')
  const [undo] = tracker.observe('field1', 'x blue cat y')
  assert.equal(undo.edited, false)
  assert.equal(undo.originalText, 'blue cat')
})
test('repeated phrases require a matching caret, and only that occurrence changes', () => {
  const tracker = new PasteTracker()
  assert.equal(track(tracker, 'cat and cat', 'cat').tracked, false)
  assert.equal(
    track(tracker, 'cat and cat', 'cat', 'paste2', 'field1', 11).tracked,
    true,
  )
  assert.equal(tracker.observe('field1', 'cat and cats')[0]?.text, undefined)
  const [change] = tracker.observe('field1', 'cat and cot')
  assert.equal(change.text, 'cot')
})
test('different fields and multiple pastes stay separate', () => {
  const tracker = new PasteTracker()
  track(tracker, 'one / two', 'one', 'a')
  track(tracker, 'one / two', 'two', 'b')
  assert.deepEqual(tracker.observe('other', 'different document'), [])
  const changes = tracker.observe('field1', 'ONE / TWO')
  assert.deepEqual(
    changes.map((change) => [change.eventId, change.text]),
    [
      ['a', 'ONE'],
      ['b', 'TWO'],
    ],
  )
})
test('UTF-16 field offsets remain correct with emoji and combining marks', () => {
  const tracker = new PasteTracker()
  const prefix = '🙂 e\u0301 '
  const pasted = 'blue 🐈'
  track(
    tracker,
    prefix + pasted + ' end',
    pasted,
    'unicode',
    'field1',
    prefix.length + pasted.length,
  )
  assert.equal(
    tracker.observe('field1', prefix + 'blue small 🐈 end')[0].text,
    'blue small 🐈',
  )
})
test('large ambiguous replacements detach tracking rather than claiming edits', () => {
  const tracker = new PasteTracker()
  const original = 'a'.repeat(1000) + 'paste' + 'b'.repeat(1000)
  track(tracker, original, 'paste')
  const [update] = tracker.observe('field1', 'c'.repeat(2200))
  assert.equal(update.trackingLost, true)
  assert.ok(!('edited' in update))
  assert.equal(tracker.hasField('field1'), false)
})
test('diff preserves additions, replacements, deletions, and Unicode', () => {
  const cases = [
    ['a cat', 'a blue cat'],
    ['blue cat', 'red cat'],
    ['some text', ''],
    ['', 'new'],
    ['🙂 e\u0301', '🙂 changed e\u0301'],
  ]
  let state = 42
  const alphabet = ['a', 'b', ' ', '\n', '🙂', 'e\u0301']
  const random = () => (state = (state * 1664525 + 1013904223) >>> 0)
  for (let i = 0; i < 150; i++) {
    const make = () =>
      Array.from(
        { length: random() % 30 },
        () => alphabet[random() % alphabet.length],
      ).join('')
    cases.push([make(), make()])
  }
  for (const [before, after] of cases) {
    const { parts } = diffText(before, after)
    assert.equal(
      parts
        .filter((part) => part.type !== 'insert')
        .map((part) => part.text)
        .join(''),
      before,
    )
    assert.equal(
      parts
        .filter((part) => part.type !== 'delete')
        .map((part) => part.text)
        .join(''),
      after,
    )
    let rebuilt = '',
      cursor = 0
    for (const edit of documentEdits(before, after).edits) {
      rebuilt += before.slice(cursor, edit.start) + edit.text
      cursor = edit.end
    }
    assert.equal(rebuilt + before.slice(cursor), after)
  }
})
test('an essay pasted in an empty editor keeps its original through heading and conclusion edits', () => {
  const tracker = new PasteTracker()
  const original = 'First paragraph.'
  tracker.track({
    eventId: 'essay',
    fieldId: 'note',
    documentText: original,
    pastedText: original,
    selectionLocation: original.length,
  })
  for (const text of [
    'Heading\nFirst paragraph.',
    'Heading\nFirst paragraph.\nConclusion.',
  ]) {
    const [revision] = tracker.observe('note', text)
    assert.equal(revision.eventId, 'essay')
    assert.equal(revision.originalText, original)
    assert.equal(revision.text, text)
  }
})
