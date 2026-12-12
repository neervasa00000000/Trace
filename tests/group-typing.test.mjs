import test from 'node:test'
import assert from 'node:assert/strict'
import { groupTyping } from '../src/data/groupTyping.mjs'
const passage = 'A resolution result from the data we already have. '.repeat(8)
const row = (atMs, text, extra = {}) => ({
  id: String(atMs),
  atMs,
  text,
  sourceApp: 'Pages',
  sourceTitle: 'Resolution Analysis',
  label: 'own',
  captureMethod: 'typing',
  ...extra,
})
test('three snapshots produce one stable row from first recorded text to latest', () => {
  const first = row(1, passage + ' soundness')
  const middle = row(2, passage + ' hhhhsoundness')
  const last = row(3, middle.text + ' hello how are you ?', {
    baseText: middle.text,
  })
  const result = groupTyping([last, middle, first])
  assert.equal(result.length, 1)
  assert.equal(result[0].originalText, first.text)
  assert.equal(result[0].text, last.text)
  assert.equal(result[0].id, first.id)
  assert.equal(result[0].atMs, 3)
})
test('independent documents, short messages and chat replies keep their rows', () => {
  const entries = [
    row(1, passage),
    row(2, passage, { sourceTitle: 'Other document' }),
    row(3, 'hello'),
    row(4, 'hello again'),
    row(5, 'hello again', { label: 'ai_reply' }),
  ]
  assert.equal(groupTyping(entries).length, entries.length)
})
test('distinct native drafts and finalized sends never merge through text similarity', () => {
  const text = passage + ' shared ending'
  const first = row(1, text, {
    typingSessionId: 'draft1',
    preserveOnClear: true,
  })
  const next = row(2, text + ' again', {
    typingSessionId: 'draft2',
    baseText: text,
  })
  assert.equal(groupTyping([next, first]).length, 2)
  assert.equal(
    groupTyping([
      row(3, text + ' edited', { typingSessionId: 'draft3', baseText: text }),
      row(1, text, { typingSessionId: 'draft2' }),
    ]).length,
    2,
  )
})
