import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { chunkResearchEvents } from '../electron/research-capture.mjs'
import { PasteTracker } from '../electron/paste-tracker.mjs'
import {
  conversationSources,
  detectConversationTurns,
  splitChatGPTTranscript,
} from '../electron/conversations.mjs'
import { localDay, splitDailyLogs } from '../electron/daily-logs.mjs'

function harness({
  packaged = false,
  accessibility = false,
  tracking = true,
} = {}) {
  const appHandlers = new Map()
  const handlers = new Map()
  const sent = []
  const healthFiles = new Map()
  const children = []
  const nativeSessions = []
  let permissionRequests = 0
  const lifecycle = []
  let day = localDay()
  const archived = new Map()
  const nativeAddon = {
    start: (typing, appText, callback) =>
      nativeSessions.push({ typing, appText, callback }),
    stop: () => {
      if (nativeSessions.length) nativeSessions.at(-1).stopped = true
    },
  }
  const source = fs
    .readFileSync(new URL('../electron/main.mjs', import.meta.url), 'utf8')
    .replace(/^import[\s\S]*?from ['"][^'"]+['"]\n/gm, '')
  const context = vm.createContext({
    randomUUID,
    chunkResearchEvents,
    shell: { openExternal: async () => {} },
    PasteTracker,
    conversationSources,
    detectConversationTurns,
    splitChatGPTTranscript,
    classifyKind: () => 'app',
    isAiSource: () => false,
    classifyClipboardContent: () => 'text',
    privacyPauseLabel: () => '',
    console,
    fs: {
      writeFileSync: (name, contents) =>
        healthFiles.set(name, JSON.parse(contents)),
    },
    process: { platform: 'darwin', env: {}, argv: ['Trace'], on() {} },
    path: { dirname: () => '', join: (...parts) => parts.join('/') },
    fileURLToPath: () => '',
    createRequire: () => () => nativeAddon,
    app: {
      getPath: () => '/test-user-data',
      isPackaged: packaged,
      requestSingleInstanceLock: () => true,
      whenReady: () => ({ then() {} }),
      on: (name, callback) => appHandlers.set(name, callback),
      relaunch: ({ args }) => lifecycle.push(['relaunch', ...args]),
      quit: () => lifecycle.push(['quit']),
    },
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    systemPreferences: {
      isTrustedAccessibilityClient: (prompt) => {
        if (prompt) permissionRequests += 1
        return accessibility
      },
    },
    localDay: (time) => (time === undefined ? day : localDay(time)),
    saveSessionStore: (data) => {
      const days = splitDailyLogs(data, day)
      for (const [key, log] of days) if (key !== day) archived.set(key, log)
      return { ok: true, session: days.get(day) }
    },
    listLogDays: () => [...archived.keys()],
    loadLogDay: (key) => archived.get(key),
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    getFrontmost: async () => null,
    helperPath: () => '/helper',
    isSelfApp: (name) => name === 'Trace',
    isBrowserApp: () => false,
    normalizeTitle: (title) => title,
    shouldSkipContentCapture: (name, title) =>
      /WhatsApp|Sign in/.test(`${name} ${title}`),
    spawn: (_bin, args) => {
      const child = new EventEmitter()
      child.stdout = new EventEmitter()
      child.stdout.setEncoding = () => {}
      child.stderr = new EventEmitter()
      child.kill = () => {
        child.killed = true
      }
      child.args = args
      children.push(child)
      return child
    },
    sent,
  })
  vm.runInContext(
    source.replaceAll('import.meta.url', "'file:///main.mjs'"),
    context,
  )
  vm.runInContext(
    'mainWindow = { isDestroyed: () => false, webContents: { send: (...args) => sent.push(args) } }',
    context,
  )
  if (tracking) vm.runInContext('trackingEnabled = true', context)
  return {
    context,
    sent,
    children,
    nativeSessions,
    healthFiles,
    lifecycle,
    setDay: (value) => {
      day = value
    },
    closeWindow: () => appHandlers.get('window-all-closed')(),
    permissionRequests: () => permissionRequests,
    emit: (msg) => nativeSessions.at(-1).callback(JSON.stringify(msg)),
    invoke: (name, value) => handlers.get(`trace:${name}`)(null, value),
    typed: (overrides = {}) => {
      context.message = {
        id: 'run1',
        appName: 'Cursor',
        windowTitle: 'notes.txt',
        text: 'hello',
        ...overrides,
      }
      vm.runInContext('recordTypedEvent(message)', context)
    },
    snapshot: () => vm.runInContext('getSessionSnapshot()', context),
  }
}

test('typing requires opt-in; text updates one run and survives delayed renderer saves', () => {
  const h = harness()
  h.typed()
  assert.equal(h.snapshot().contentChunks.length, 0)
  h.invoke('setTyping', true)
  assert.equal(h.nativeSessions.at(-1).typing, true)
  assert.deepEqual(Array.from(h.children[0].args), ['--watch'])
  h.typed()
  h.typed({ text: 'hello world' })
  assert.equal(h.snapshot().contentChunks.length, 1)
  assert.equal(h.snapshot().contentChunks[0].text, 'hello world')
  h.invoke('saveSessionPartial', { contentChunks: [] })
  assert.equal(h.snapshot().contentChunks[0].text, 'hello world')
  assert.equal(h.sent.filter(([name]) => name === 'trace:typed').length, 2)
})

test('research journal sees native field revisions while the existing Content run remains compact', () => {
  const h = harness()
  h.context.researchRows = []
  vm.runInContext(
    'researchStore = { record: (row) => researchRows.push(row), end() {}, start() {} }',
    h.context,
  )
  h.invoke('setTyping', true)
  h.typed({ fullField: true, fieldId: 'field-1', text: 'hello' })
  h.typed({ fullField: true, fieldId: 'field-1', text: 'hello world' })
  assert.equal(h.snapshot().contentChunks.length, 1)
  assert.ok(h.context.researchRows.some((row) => row.event_type === 'input'))
  assert.ok(
    h.context.researchRows.some(
      (row) => row.event_type === 'insert' && row.event_value === ' world',
    ),
  )
  const count = h.context.researchRows.length
  h.invoke('setTracking', false)
  h.typed({ text: 'private while off' })
  assert.equal(h.context.researchRows.length, count)
})

test('middle edits keep full field text and a baseText snapshot for highlighting', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.typed({
    text: 'pro heello cessed',
    baseText: 'processed',
  })
  const chunk = h.snapshot().contentChunks[0]
  assert.equal(chunk.text, 'pro heello cessed')
  assert.equal(chunk.baseText, 'processed')
  assert.equal(chunk.originalText, 'processed')
})

test('Tracking Off kills helper, stops capture and revokes typing opt-in', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.invoke('setTracking', false)
  assert.ok(h.children[0].killed)
  h.typed()
  assert.equal(h.snapshot().contentChunks.length, 0)
  assert.equal(h.invoke('setTyping', true).enabled, false)
  h.invoke('setTracking', true)
  assert.ok(h.nativeSessions.every((session) => session.stopped))
})

test('closing Trace stops native capture while preserving choices for reopening', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.invoke('setAppText', true)
  h.closeWindow()
  assert.equal(h.snapshot().capturePreferences.typing, true)
  assert.equal(h.snapshot().capturePreferences.appText, true)
  assert.equal(h.snapshot().trackingOn, true)
  assert.ok(h.nativeSessions.at(-1).stopped)
  assert.ok(h.children.at(-1).killed)
})

test('private/oversized messages are rejected and old helpers cannot send after restart', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.typed({ appName: 'WhatsApp' })
  h.typed({ windowTitle: 'Sign in' })
  h.typed({ text: 'x'.repeat(32769) })
  assert.equal(h.snapshot().contentChunks.length, 0)
  const old = h.children[0]
  h.invoke('setTyping', false)
  h.invoke('setTyping', true)
  old.stdout.emit(
    'data',
    JSON.stringify({
      type: 'typed',
      id: 'stale',
      appName: 'Cursor',
      text: 'old',
    }) + '\n',
  )
  assert.equal(h.snapshot().contentChunks.length, 0)
  h.emit({ type: 'typingStatus', state: 'permission' })
  assert.equal(h.sent.at(-1)[1].typingState, 'permission')
  assert.equal(h.sent.at(-1)[1].accessibility, false)
})

test('app text is separately enabled, arrives through native callbacks and survives renderer saves', () => {
  const h = harness()
  h.invoke('setAppText', true)
  assert.equal(h.nativeSessions.at(-1).appText, true)
  assert.equal(h.nativeSessions.at(-1).typing, false)
  assert.equal(h.permissionRequests(), 1)
  const child = h.children.at(-1)
  const payload =
    JSON.stringify({
      type: 'appText',
      id: 'doc1',
      text: 'AI response or document text',
      appName: 'Claude',
      windowTitle: 'Conversation',
    }) + '\n'
  h.emit(JSON.parse(payload))
  assert.equal(h.snapshot().contentChunks[0].label, 'observed')
  assert.equal(h.snapshot().contentChunks[0].sourceApp, 'Claude')
  h.invoke('saveSessionPartial', { contentChunks: [] })
  assert.equal(
    h.snapshot().contentChunks[0].text,
    'AI response or document text',
  )
  h.emit({
    type: 'appText',
    id: 'doc1',
    text: 'Updated response',
    appName: 'Claude',
  })
  assert.equal(h.snapshot().contentChunks.length, 1)
  assert.equal(h.snapshot().contentChunks[0].text, 'Updated response')
  h.invoke('setTracking', false)
  child.stdout.emit('data', payload)
  assert.equal(h.snapshot().contentChunks[0].text, 'Updated response')
  h.invoke('setTracking', true)
  assert.ok(!h.children.at(-1).args.includes('--app-text'))
})

test('native permission telemetry is persisted without captured text', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.emit({
    type: 'typingStatus',
    state: 'ready',
    accessibility: true,
    inputMonitoring: true,
    receivedEvents: 7,
    recordedEvents: 4,
    processBundleId: 'research.trace.app',
    inProcess: true,
  })
  const health = [...h.healthFiles.values()].at(-1)
  assert.equal(health.accessibility, true)
  assert.equal(health.recordedEvents, 4)
  assert.equal(health.typingState, 'ready')
  assert.ok(!('text' in health))
  assert.equal(health.inProcess, true)
  assert.equal(health.processBundleId, 'research.trace.app')
  const previousRequests = h.permissionRequests()
  const previousSessions = h.nativeSessions.length
  h.invoke('requestCapturePermission')
  assert.ok(h.permissionRequests() > previousRequests)
  assert.equal(h.nativeSessions.length, previousSessions + 1)
})

test('a delayed content save cannot change Tracking after it is stopped', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.invoke('setTracking', false)
  h.invoke('saveSessionPartial', { trackingOn: true, contentChunks: [] })
  assert.equal(h.snapshot().trackingOn, false)
  h.typed({ appName: 'ChatGPT', text: 'Do not record while stopped' })
  assert.equal(h.snapshot().contentChunks.length, 0)
})

test('typing in Trace is accepted when opted in, matching cross-app capture scope', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.typed({ appName: 'Trace', text: 'Text entered in Trace' })
  assert.equal(h.snapshot().contentChunks[0].text, 'Text entered in Trace')
})

test('clipboard text is persisted in Content even before renderer subscribes', () => {
  const h = harness()
  h.context.clip = {
    id: 'copy1',
    action: 'copy',
    at: '12:00:00',
    atMs: Date.now(),
    text: 'Copied paragraph',
    provenance: 'paste',
    charCount: 16,
    wordCount: 2,
    sourceApp: 'Word',
    sourceTitle: 'Assignment',
  }
  vm.runInContext('upsertAndSendClipboard(clip)', h.context)
  assert.equal(h.snapshot().contentChunks[0].text, 'Copied paragraph')
  assert.equal(h.snapshot().contentChunks[0].captureMethod, 'clipboard')
  h.invoke('saveSessionPartial', { contentChunks: [] })
  assert.equal(h.snapshot().contentChunks[0].text, 'Copied paragraph')
})

test('callbacks from a stopped native capture session cannot add text after restart', () => {
  const h = harness()
  h.invoke('setTyping', true)
  const old = h.nativeSessions.at(-1)
  h.invoke('setTyping', false)
  h.invoke('setTyping', true)
  old.callback(
    JSON.stringify({
      type: 'typed',
      id: 'stale',
      text: 'stale input',
      appName: 'Cursor',
    }),
  )
  assert.equal(h.snapshot().contentChunks.length, 0)
  h.emit({ type: 'typed', id: 'new', text: 'new input', appName: 'Cursor' })
  assert.equal(h.snapshot().contentChunks[0].text, 'new input')
})

test('pasted edits reach Clipboard and Content; source copy remains unchanged', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.context.clip = {
    id: 'copy-source',
    action: 'copy',
    at: '12:00:00',
    atMs: Date.now(),
    text: 'blue cat',
    provenance: 'paste',
    charCount: 8,
    wordCount: 2,
    sourceApp: 'Word',
    sourceTitle: 'Source',
  }
  vm.runInContext(
    'lastCopiedContext = clip; upsertAndSendClipboard(clip)',
    h.context,
  )
  h.emit({
    type: 'fieldPaste',
    id: 'native-paste-1',
    fieldId: 'field1',
    appName: 'Cursor',
    windowTitle: 'Assignment',
    text: 'Before blue cat after',
    pastedText: 'blue cat',
    selectionLocation: 15,
  })
  h.emit({
    type: 'fieldText',
    fieldId: 'field1',
    appName: 'Cursor',
    windowTitle: 'Assignment',
    text: 'Before blue small cat after',
  })
  let snapshot = h.snapshot()
  let paste = snapshot.clipboardEvents.find((event) => event.action === 'paste')
  assert.equal(paste.provenance, 'modified_after_paste')
  assert.equal(paste.text, 'blue small cat')
  assert.equal(paste.originalText, 'blue cat')
  const chunk = snapshot.contentChunks.find(
    (item) => item.id === `chunk-${paste.id}`,
  )
  assert.equal(chunk.label, 'modified_after_paste')
  assert.equal(chunk.text, 'blue small cat')
  assert.equal(
    snapshot.clipboardEvents.find((event) => event.id === 'copy-source').text,
    'blue cat',
  )
  h.invoke('saveSessionPartial', { contentChunks: [] })
  assert.equal(
    h.snapshot().contentChunks.find((item) => item.id === chunk.id).text,
    'blue small cat',
  )
  h.emit({
    type: 'fieldText',
    fieldId: 'field1',
    appName: 'Cursor',
    windowTitle: 'Assignment',
    text: 'Before blue cat after',
  })
  paste = h.snapshot().clipboardEvents.find((event) => event.action === 'paste')
  assert.equal(paste.provenance, 'paste')
  assert.equal(paste.originalText, 'blue cat')
})

test('repeated native paste samples do not create duplicate history entries', () => {
  const h = harness()
  h.invoke('setTyping', true)
  const message = {
    type: 'fieldPaste',
    id: 'native-paste-2',
    fieldId: 'field1',
    appName: 'Cursor',
    windowTitle: 'Assignment',
    text: 'a pasted paragraph',
    pastedText: 'pasted paragraph',
  }
  h.emit(message)
  h.emit(message)
  h.emit(message)
  assert.equal(
    h.snapshot().clipboardEvents.filter((event) => event.action === 'paste')
      .length,
    1,
  )
  h.invoke('setTracking', false)
  h.emit({
    type: 'fieldText',
    fieldId: 'field1',
    appName: 'Cursor',
    text: 'a modified paragraph',
  })
  assert.equal(h.snapshot().clipboardEvents[0].text, 'pasted paragraph')
})

test('browser turns save distinct user and AI roles and update a streaming reply in place', () => {
  const h = harness()
  h.invoke('setAppText', true)
  const turn = (key, heading, text) => ({
    key,
    role: 'article',
    children: [
      { role: 'group', children: [{ role: 'heading', text: heading }] },
      { role: 'wrapper', text },
      { role: 'button', text: 'Copy response' },
    ],
  })
  const snapshot = (reply) => ({
    type: 'appText',
    id: 'window-1',
    appName: 'Chrome',
    windowTitle: 'Example conversation',
    text: 'Mixed prompt, reply and toolbar',
    conversation: {
      scope: 'window-1',
      pageUrl: 'https://chatgpt.com/c/example?ignored=1',
      nodes: [
        turn('prompt-1', 'You said:', 'Explain photosynthesis.'),
        turn('reply-1', 'ChatGPT said:', reply),
      ],
    },
  })
  h.emit(snapshot('Plants convert'))
  let chunks = h.snapshot().contentChunks
  assert.equal(chunks.length, 2)
  const [reply, prompt] = chunks
  assert.equal(prompt.label, 'user_message')
  assert.equal(reply.label, 'ai_reply')
  assert.equal(reply.conversationProvider, 'ChatGPT')
  h.emit(snapshot('Plants convert sunlight into chemical energy.'))
  h.emit(snapshot('Plants convert sunlight into chemical energy.'))
  chunks = h.snapshot().contentChunks
  assert.equal(chunks.length, 2)
  assert.equal(chunks[0].id, reply.id)
  assert.equal(chunks[0].atMs, reply.atMs)
  assert.equal(chunks[0].text, 'Plants convert sunlight into chemical energy.')
  assert.equal(chunks[0].sourceUrl, 'https://chatgpt.com/c/example?ignored=1')
  assert.equal(prompt.sourceUrl, chunks[0].sourceUrl)
  assert.equal(chunks[0].originalText, 'Plants convert')
  assert.equal(chunks[0].baseText, 'Plants convert')
  h.emit(snapshot('Plants convert sunlight into energy.'))
  assert.equal(h.snapshot().contentChunks[0].originalText, 'Plants convert')
  assert.equal(
    h.snapshot().contentChunks[0].baseText,
    'Plants convert sunlight into chemical energy.',
  )
  assert.equal(h.sent.filter(([name]) => name === 'trace:typed').length, 4)
  h.invoke('setAppText', false)
  h.emit(snapshot('A new response'))
  assert.equal(
    h.snapshot().contentChunks[0].text,
    'Plants convert sunlight into energy.',
  )
})

test('desktop author labels are accepted, while lookalike sites and unmarked text stay observed', () => {
  const h = harness()
  h.invoke('setAppText', true)
  const capture = {
    type: 'appText',
    id: 'chat',
    appName: 'ChatGPT',
    text: 'Unknown authorship',
    conversation: {
      scope: 'app-window',
      appId: 'com.openai.chat',
      nodes: [
        { key: 'draft', role: 'input', text: 'Unsent draft' },
        {
          key: 'user',
          role: 'group',
          label: 'User message',
          children: [{ role: 'wrapper', text: 'A question' }],
        },
        {
          key: 'reply',
          role: 'group',
          label: 'Assistant',
          children: [{ role: 'wrapper', text: 'A reply' }],
        },
      ],
    },
  }
  h.emit(capture)
  assert.equal(h.snapshot().contentChunks.length, 2)
  assert.equal(h.snapshot().contentChunks[0].label, 'ai_reply')
  h.emit({
    ...capture,
    id: 'other',
    conversation: {
      ...capture.conversation,
      pageUrl: 'https://chatgpt.com.example.org/c/test',
    },
  })
  assert.equal(h.snapshot().contentChunks[0].label, 'observed')
  h.emit({
    ...capture,
    id: 'unmarked',
    conversation: {
      ...capture.conversation,
      nodes: [
        {
          key: 'text',
          role: 'group',
          children: [{ role: 'wrapper', text: 'AI reply' }],
        },
      ],
    },
  })
  assert.equal(h.snapshot().contentChunks[0].label, 'observed')
  h.emit({ ...capture, windowTitle: 'Sign in' })
  assert.equal(h.snapshot().contentChunks.length, 4)
})

test('day rollover archives earlier records and clears the live list with capture choices intact', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.invoke('setAppText', true)
  h.typed()
  const oldDay = h.snapshot().dayKey
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  h.setDay(localDay(tomorrow.getTime()))

  const live = h.invoke('getSessionData')
  assert.equal(live.contentChunks.length, 0)
  assert.equal(live.capturePreferences.typing, true)
  assert.equal(live.capturePreferences.appText, true)
  assert.ok(h.nativeSessions.at(-2).stopped)
  assert.equal(h.invoke('getLogDay', oldDay).contentChunks[0].text, 'hello')
  assert.equal(
    h.sent.filter(([channel]) => channel === 'trace:dayChanged').length,
    1,
  )
  assert.equal(
    h.invoke('saveSessionPartial', { dayKey: oldDay, contentChunks: [] }).ok,
    false,
  )
})

test('paste provenance follows the matching clipboard change and keeps unknown sources distinct', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.emit({
    type: 'copy',
    appName: 'Chrome',
    windowTitle: 'Research notes',
    text: 'A paragraph',
    changeCount: 31,
  })
  h.emit({
    type: 'paste',
    appName: 'Word',
    windowTitle: 'Assignment',
    text: 'A paragraph',
    changeCount: 32,
  })
  const unknown = h.snapshot().clipboardEvents[0]
  assert.equal(unknown.sourceApp, 'Unknown source')
  assert.equal(unknown.targetApp, 'Word')

  h.emit({
    type: 'copy',
    appName: 'Chrome',
    windowTitle: 'Research notes',
    text: 'A different paragraph',
    changeCount: 33,
  })
  h.emit({
    type: 'paste',
    id: 'native-paste',
    appName: 'Word',
    windowTitle: 'Assignment',
    text: 'A different paragraph',
    changeCount: 33,
  })
  h.emit({
    type: 'fieldPaste',
    id: 'native-paste',
    appName: 'Word',
    windowTitle: 'Assignment',
    fieldId: 'doc',
    pastedText: 'A different paragraph',
    text: 'A different paragraph',
    selectionLocation: 21,
    changeCount: 33,
  })
  const pastes = h
    .snapshot()
    .clipboardEvents.filter((event) => event.action === 'paste')
  assert.equal(pastes.length, 2)
  assert.equal(pastes[0].sourceApp, 'Chrome')
  assert.equal(pastes[0].sourceTitle, 'Research notes')
  assert.equal(pastes[0].targetTitle, 'Assignment')
  assert.equal(pastes[0].editTracking, 'active')
})

test('a slow focus probe cannot overlap or publish after tracking restarts', async () => {
  const h = harness()
  let resolveFocus
  let probes = 0
  h.context.getFrontmost = () => {
    probes += 1
    return new Promise((resolve) => {
      resolveFocus = resolve
    })
  }
  h.context.isNoiseApp = () => false
  h.context.isWhatsAppContext = () => false
  h.context.stableFocusKey = (app) => app
  const pending = vm.runInContext('pollFocus()', h.context)
  await vm.runInContext('pollFocus()', h.context)
  assert.equal(probes, 1)
  h.invoke('setTracking', false)
  h.invoke('setTracking', true)
  resolveFocus({ appName: 'TextEdit', windowTitle: 'Old window' })
  await pending
  assert.equal(h.snapshot().activityEvents.length, 0)
})

test('sending a new chat preserves typed text when a delayed sample sees the cleared composer', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.typed({ appName: 'Google Chrome', text: 'hello', preserveOnClear: true })
  h.typed({ appName: 'Google Chrome', text: '' })
  assert.equal(h.snapshot().contentChunks[0].text, 'hello')
  h.typed({ id: 'empty-composer', appName: 'Google Chrome', text: '\n' })
  assert.equal(h.snapshot().contentChunks.length, 1)
})

test('the first exchange in the desktop ChatGPT build uses ChatGPT author markers', () => {
  const h = harness()
  h.invoke('setAppText', true)
  const snapshot = {
    type: 'appText',
    id: 'first-chat',
    appName: 'ChatGPT',
    windowTitle: 'New chat',
    text: '',
    conversation: {
      scope: 'first-chat',
      appId: 'com.openai.codex',
      appName: 'ChatGPT',
      nodes: [],
    },
  }
  h.emit(snapshot)
  assert.equal(h.snapshot().contentChunks.length, 0)
  const turn = (key, label, text) => ({
    key,
    role: 'group',
    label,
    children: [{ role: 'wrapper', text }],
  })
  snapshot.conversation.nodes = [
    turn('user-1', 'You said', 'hello'),
    turn('assistant-1', 'ChatGPT said', 'Hello! What are we working on today?'),
  ]
  h.emit(snapshot)
  assert.deepEqual(
    Array.from(h.snapshot().contentChunks, (chunk) => chunk.label),
    ['ai_reply', 'user_message'],
  )
})

test('a flattened ChatGPT transcript keeps all four turns distinct and updates a streamed reply', () => {
  const h = harness()
  h.invoke('setAppText', true)
  const pair = (key, marker, text) => [
    { key, role: 'heading', text: marker },
    { role: 'wrapper', text },
    { role: 'button', text: 'Copy' },
  ]
  const snapshot = {
    type: 'appText',
    id: 'greeting',
    appName: 'Google Chrome',
    windowTitle: 'Greeting exchange',
    text: '',
    conversation: {
      scope: 'greeting',
      pageUrl: 'https://chatgpt.com/c/example',
      nodes: [
        {
          role: 'group',
          key: 'transcript',
          children: [
            ...pair('user-1', 'You said:', 'hi'),
            ...pair(
              'assistant-1',
              'ChatGPT said:',
              'Hi! How can I help you today?',
            ),
            ...pair('user-2', 'You said:', 'helllo'),
            ...pair('assistant-2', 'ChatGPT said:', 'Hellooo!'),
          ],
        },
      ],
    },
  }
  h.emit(snapshot)
  const rows = h.snapshot().contentChunks
  assert.deepEqual(
    Array.from(rows, (row) => row.label),
    ['ai_reply', 'user_message', 'ai_reply', 'user_message'],
  )
  assert.deepEqual(
    Array.from(rows, (row) => row.text),
    ['Hellooo!', 'helllo', 'Hi! How can I help you today?', 'hi'],
  )
  snapshot.conversation.nodes[0].children[10].text = "Hellooo! How's it going?"
  h.emit(snapshot)
  assert.equal(h.snapshot().contentChunks.length, 4)
  assert.equal(h.snapshot().contentChunks[0].id, rows[0].id)
  assert.equal(h.snapshot().contentChunks[0].text, "Hellooo! How's it going?")
})

test('permission repair requests one relaunch for a denied packaged app and leaves an active grant alone', () => {
  const denied = harness({ packaged: true })
  assert.equal(denied.invoke('repairAccessibility').ok, true)
  assert.equal(denied.invoke('repairAccessibility').ok, true)
  assert.deepEqual(denied.lifecycle, [
    ['relaunch', '--repair-trace-accessibility'],
    ['quit'],
  ])

  const trusted = harness({ packaged: true, accessibility: true })
  assert.equal(trusted.invoke('repairAccessibility').ok, true)
  assert.deepEqual(trusted.lifecycle, [])
})

test('a combined ChatGPT accessibility value saves each turn with its speaker and omits page controls', () => {
  const h = harness()
  h.invoke('setAppText', true)
  const text = [
    'hello',
    'ChatGPT said:',
    'How can I help?',
    'You said:',
    'A second question',
    'ChatGPT said:',
    'A second reply',
    'ChatGPT can make mistakes. Check important info.',
    'Latest response',
    'Instant',
  ].join('\n')
  const snapshot = {
    scope: 'chat-window',
    pageUrl: 'https://chatgpt.com/c/example',
    nodes: [
      {
        role: 'group',
        key: 'transcript',
        label: 'You said:',
        children: [{ role: 'wrapper', text }],
      },
    ],
  }
  h.emit({ type: 'appText', appName: 'Google Chrome', conversation: snapshot })
  const chunks = h.snapshot().contentChunks
  assert.deepEqual(
    Array.from(chunks, (row) => [row.label, row.text]),
    [
      ['ai_reply', 'A second reply'],
      ['user_message', 'A second question'],
      ['ai_reply', 'How can I help?'],
      ['user_message', 'hello'],
    ],
  )
  assert.equal(
    splitChatGPTTranscript('A prompt\nChatGPT said:\nQuoted text', 'user')
      .length,
    0,
  )
  const [legacy] = detectConversationTurns({
    ...snapshot,
    nodes: [
      {
        role: 'group',
        key: 'transcript',
        label: 'You said:',
        children: [{ role: 'wrapper', text: 'hello' }],
      },
    ],
  })
  h.context.legacyChunk = {
    ...chunks[0],
    id: legacy.id,
    label: 'user_message',
    text,
  }
  const migrated = vm.runInContext(
    'expandCombinedChatRows([legacyChunk])',
    h.context,
  )
  assert.deepEqual(
    Array.from(migrated, (row) => row.id),
    Array.from(chunks, (row) => row.id),
  )
})

test('actual key events are journaled separately from text snapshots and obey capture controls', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.context.keys = []
  vm.runInContext(
    'researchStore = { record: row => keys.push(row), start() {}, end() {} }',
    h.context,
  )
  const key = {
    type: 'typingKey',
    id: 'key1',
    draftId: 'draft1',
    fieldId: 'field1',
    keyCode: 0,
    key: 'a',
    modifiers: ['shift', 'made-up'],
    appName: 'TextEdit',
    windowTitle: 'Draft',
    atMs: Date.now(),
  }
  h.emit(key)
  assert.equal(h.context.keys.length, 1)
  assert.equal(h.context.keys[0].event_type, 'keydown')
  assert.equal(h.context.keys[0].version, 'v4-native-keys')
  const value = JSON.parse(h.context.keys[0].event_value)
  assert.equal(value.key, 'a')
  assert.equal(value.draftId, 'draft1')
  assert.deepEqual(value.modifiers, ['shift'])
  assert.equal(h.snapshot().contentChunks.length, 0)
  h.emit({ ...key, id: 'private', windowTitle: 'Sign in' })
  h.emit({ ...key, id: 'invalid', keyCode: 9999 })
  assert.equal(h.context.keys.length, 1)
  h.invoke('setTracking', false)
  h.emit({ ...key, id: 'off' })
  assert.equal(h.context.keys.length, 1)
})

test('one typing session updates through editing and finalization; the next sent message stays separate', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.typed({ draftId: 'draft1', text: 'helo', keyCount: 4 })
  h.typed({ draftId: 'draft1', text: 'hello', keyCount: 6 })
  h.typed({
    draftId: 'draft1',
    text: 'hello',
    keyCount: 7,
    preserveOnClear: true,
  })
  h.typed({ draftId: 'draft1', text: '' })
  const first = h.snapshot().contentChunks[0]
  assert.equal(first.label, 'own')
  assert.equal(first.typingSessionId, 'draft1')
  assert.equal(first.text, 'hello')
  assert.equal(first.originalText, 'helo')
  assert.equal(first.keyCount, 7)
  h.typed({ id: 'run2', draftId: 'draft2', text: 'hello again' })
  assert.equal(h.snapshot().contentChunks.length, 2)
})

test('background observation is still retained when the visible log hides it', () => {
  const h = harness()
  h.invoke('setAppText', true)
  h.emit({
    type: 'appText',
    id: 'background',
    appName: 'TextEdit',
    windowTitle: 'Draft',
    text: 'Background context',
  })
  assert.equal(h.snapshot().contentChunks[0].label, 'observed')
  assert.equal(h.snapshot().contentChunks[0].text, 'Background context')
})

test('native draft edits inside a pasted field still keep their TYPED record', () => {
  const h = harness()
  h.invoke('setTyping', true)
  h.emit({
    type: 'fieldPaste',
    id: 'paste-for-draft',
    fieldId: 'pasted-field',
    appName: 'TextEdit',
    windowTitle: 'Draft',
    text: 'blue cat',
    pastedText: 'blue cat',
    selectionLocation: 8,
  })
  h.typed({
    id: 'paste-edit',
    draftId: 'draft-paste-edit',
    fieldId: 'pasted-field',
    fullField: true,
    appName: 'TextEdit',
    windowTitle: 'Draft',
    text: 'blue small cat',
    typedText: 'small ',
    keyCount: 6,
  })
  const typed = h
    .snapshot()
    .contentChunks.find((row) => row.captureMethod === 'typing')
  assert.equal(typed.label, 'own')
  assert.equal(typed.text, 'blue small cat')
  assert.equal(typed.keyCount, 6)
  assert.equal(
    h.snapshot().clipboardEvents.find((row) => row.action === 'paste')
      .originalText,
    'blue cat',
  )
  h.emit({ type: 'fieldReset', fieldId: 'pasted-field' })
  h.emit({
    type: 'fieldText',
    fieldId: 'pasted-field',
    appName: 'TextEdit',
    text: 'next message',
  })
  assert.equal(
    h.snapshot().clipboardEvents.find((row) => row.action === 'paste').text,
    'blue small cat',
  )
})

test('fresh launches capture nothing until Record typing is explicitly selected', () => {
  const h = harness({ tracking: false })
  assert.equal(h.invoke('getTracking').tracking, false)
  assert.equal(h.invoke('getTracking').typingEnabled, false)
  h.typed({ text: 'not recorded before starting' })
  vm.runInContext(
    "recordCopyEvent({ hintApp: 'Fixture Editor', hintWindow: 'Draft', hintText: 'not recorded' })",
    h.context,
  )
  assert.equal(h.snapshot().contentChunks.length, 0)
  assert.equal(h.snapshot().clipboardEvents.length, 0)
  assert.equal(h.children.length, 0)
  h.invoke('startTextCapture')
  assert.equal(h.invoke('getTracking').tracking, true)
  assert.equal(h.invoke('getTracking').typingEnabled, true)
  assert.equal(h.invoke('getTracking').appTextEnabled, true)
  h.typed({ text: 'recorded after starting' })
  assert.equal(h.snapshot().contentChunks[0].text, 'recorded after starting')
})
