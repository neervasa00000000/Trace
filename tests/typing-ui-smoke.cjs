const { app, BrowserWindow, ipcMain } = require('electron')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..'),
  temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-typing-ui-'))
app.setPath('userData', temporary)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function waitFor(predicate, description) {
  const deadline = Date.now() + 8000
  while (Date.now() < deadline) {
    if (await predicate()) return
    await wait(50)
  }
  throw new Error(`Timed out waiting for ${description}`)
}
app.whenReady().then(async () => {
  const { appendKeySession, keyLabel } =
    await import('../src/data/typingKeys.mjs')
  const dayKey = '2026-12-12',
    errors = [],
    calls = []
  const phrase = 'My unsent draft needs a clearer opening. '
  const keys = Array.from({ length: 121 }, (_, i) => ({
    id: `key${i}`,
    draftId: 'draft1',
    fieldId: 'field1',
    sessionId: 'session1',
    sequence: i + 1,
    atMs: Date.parse('2026-12-12T01:00:00Z') + i,
    appName: 'Fixture Editor',
    windowTitle: 'Unsent draft',
    keyCode: i === 120 ? 51 : 0,
    key: i === 120 ? '\u007f' : phrase[i % phrase.length],
    modifiers: [],
    repeat: false,
  }))
  const rawKey = {
    ...keys[0],
    id: 'raw',
    draftId: 'canvas',
    appName: 'Canvas Editor',
    sequence: 122,
    key: 'x',
  }
  let sessions = [...keys, rawKey].reduce(appendKeySession, [])
  const status = {
    tracking: false,
    accessibility: true,
    typingEnabled: false,
    typingState: 'off',
    appTextEnabled: false,
    appTextState: 'off',
  }
  const common = {
    dwellSec: 0,
    startedAt: '12:00:00',
    atMs: keys[0].atMs,
    sourceApp: 'Fixture Editor',
    sourceTitle: 'Unsent draft',
  }
  const chunks = [
    {
      ...common,
      id: 'typed-draft1',
      typingSessionId: 'draft1',
      text: 'Unsent fixture paragraph',
      keyCount: 1,
      label: 'own',
      captureMethod: 'typing',
    },
    {
      ...common,
      id: 'observed',
      text: 'OBSERVED PRIVATE FIXTURE',
      label: 'observed',
      captureMethod: 'app_text',
    },
    {
      ...common,
      id: 'prompt',
      text: 'Snapshot only prompt',
      label: 'user_message',
      captureMethod: 'conversation',
    },
    {
      ...common,
      id: 'reply',
      text: 'AI example reply',
      label: 'ai_reply',
      captureMethod: 'conversation',
    },
  ]
  const clipboardEvents = [
    {
      id: 'copy',
      action: 'copy',
      at: '12:00:00',
      atMs: keys[0].atMs,
      text: 'blue cat',
      charCount: 8,
      wordCount: 2,
      lineCount: 1,
      contentType: 'text',
      provenance: 'paste',
      sourceApp: 'Browser',
      sourceTitle: 'Source page',
      formats: ['text/plain'],
    },
    {
      id: 'paste',
      sourceCopyId: 'copy',
      action: 'paste',
      at: '12:00:01',
      atMs: keys[0].atMs + 1000,
      text: 'blue small cat',
      originalText: 'blue cat',
      editedAtMs: keys[0].atMs + 2000,
      charCount: 14,
      wordCount: 3,
      lineCount: 1,
      contentType: 'text',
      provenance: 'modified_after_paste',
      sourceApp: 'Browser',
      sourceTitle: 'Source page',
      targetApp: 'Fixture Editor',
      targetTitle: 'Destination document',
      formats: ['text/plain'],
    },
  ]
  ipcMain.handle('trace:getTracking', () => status)
  ipcMain.handle('trace:getSessionData', () => ({
    dayKey,
    activityEvents: [],
    clipboardEvents,
    contentChunks: chunks,
    trackingOn: status.tracking,
  }))
  ipcMain.handle('trace:listLogDays', () => [])
  ipcMain.handle('trace:getTypingHistory', (_, request) => {
    if (!request.draftId) return { sessions, keys: [], total: 0, offset: 0 }
    const rows = [...keys, rawKey].filter(
        (key) =>
          key.draftId === request.draftId &&
          (!request.keyQuery ||
            keyLabel(key)
              .toLowerCase()
              .includes(request.keyQuery.toLowerCase())),
      ),
      offset = request.offset || 0
    return {
      sessions: [],
      keys: rows.slice(offset, offset + 100),
      total: rows.length,
      offset,
    }
  })
  let win
  ipcMain.handle('trace:startTextCapture', () => {
    calls.push('startTextCapture')
    Object.assign(status, {
      tracking: true,
      typingEnabled: true,
      typingState: 'ready',
      typingApp: 'Fixture Editor',
      appTextEnabled: true,
      appTextState: 'ready',
    })
    win.webContents.send('trace:status', status)
    return { tracking: true }
  })
  ipcMain.handle('trace:setTracking', (_, tracking) => {
    calls.push('pause')
    Object.assign(status, {
      tracking,
      typingEnabled: false,
      typingState: 'off',
      appTextEnabled: false,
      appTextState: 'off',
    })
    win.webContents.send('trace:status', status)
    return { tracking }
  })
  win = new BrowserWindow({
    width: 1180,
    height: 850,
    show: false,
    title: 'Trace isolated UI verification',
    webPreferences: {
      preload: path.join(root, 'electron/preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  })
  win.webContents.on('console-message', (event) => {
    if (event.level === 'error') errors.push(event.message)
  })
  const evaluate = (js) => win.webContents.executeJavaScript(js)
  const select = async (label, value) => {
    await evaluate(
      `(() => { const label = [...document.querySelectorAll('.content-filters label')].find(e => e.firstChild.textContent === ${JSON.stringify(label)}); const element = label.querySelector('select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(element, ${JSON.stringify(value)}); element.dispatchEvent(new Event('change',{bubbles:true})); })()`,
    )
    await wait(80)
  }
  const rows = () =>
    evaluate(`document.querySelector('.content-list')?.innerText || ''`)
  try {
    await win.loadFile(path.join(root, 'dist/index.html'))
    await waitFor(
      async () => (await rows()).includes('121 keys'),
      'saved key history hydration',
    )
    assert.match(await rows(), /My unsent draft/)
    assert.match(await rows(), /121 keys/)
    await evaluate(`document.querySelector('.clipboard-shortcut').click()`)
    await wait(80)
    assert.match(await rows(), /Source page/)
    assert.match(await rows(), /Destination document/)
    assert.match(await rows(), /EDITED PASTE/)
    assert.ok(
      await evaluate(`document.querySelector('.content-list ins') !== null`),
    )
    await select('Show', 'typed')
    await evaluate(`document.querySelector('.field-text summary').click()`)
    await wait(80)
    assert.match(await rows(), /Unsent fixture paragraph/)
    assert.match(await rows(), /Canvas Editor/)
    assert.doesNotMatch(
      await rows(),
      /OBSERVED|Snapshot only prompt|AI example reply/,
    )
    assert.equal(
      await evaluate(`!!document.querySelector('.passage-compare')`),
      false,
    )
    await evaluate(`document.querySelector('.key-history summary').click()`)
    await wait(100)
    assert.equal(
      await evaluate(`document.querySelectorAll('.key-events li').length`),
      100,
    )
    await evaluate(
      `[...document.querySelectorAll('.key-history button')].find(e=>e.textContent==='Next keys').click()`,
    )
    await wait(100)
    assert.equal(
      await evaluate(`document.querySelectorAll('.key-events li').length`),
      21,
    )
    assert.match(
      await evaluate(`document.querySelector('.key-events').innerText`),
      /Backspace/,
    )
    await evaluate(`document.querySelector('.key-history input').focus()`)
    for (const character of 'Backspace')
      win.webContents.sendInputEvent({ type: 'char', keyCode: character })
    await wait(350)
    assert.equal(
      await evaluate(`document.querySelectorAll('.key-events li').length`),
      1,
    )
    await select('App', 'Canvas Editor')
    assert.doesNotMatch(await rows(), /Unsent fixture paragraph/)
    assert.match(await rows(), /Keystroke transcript/)
    await select('App', '')
    await select('Show', 'ai')
    assert.match(await rows(), /AI example reply/)
    assert.doesNotMatch(await rows(), /Unsent fixture paragraph/)
    await select('Show', 'typed')
    await evaluate(`document.querySelector('input[type=search]').focus()`)
    win.webContents.sendInputEvent({ type: 'char', keyCode: 'z' })
    await wait(100)
    assert.equal(
      await evaluate(`document.querySelector('input[type=search]').value`),
      'z',
    )
    assert.equal(await rows(), '')
    await evaluate(
      `[...document.querySelectorAll('button')].find(e=>e.textContent==='Reset filters').click()`,
    )
    await wait(100)
    const live = {
      ...rawKey,
      id: 'live-key',
      sequence: 123,
      atMs: rawKey.atMs + 200,
      key: 'y',
      dayKey,
    }
    sessions = appendKeySession(sessions, live)
    win.webContents.send('trace:key', live)
    await wait(100)
    assert.match(await rows(), /2 keys/)
    await evaluate(`document.querySelector('.track-btn').click()`)
    await wait(100)
    assert.deepEqual(calls, ['startTextCapture'])
    assert.equal(
      await evaluate(
        `document.querySelector('.track-btn').getAttribute('aria-pressed')`,
      ),
      'true',
    )
    assert.match(
      await evaluate(`document.querySelector('.recording-status').innerText`),
      /Fixture Editor/,
    )
    await evaluate(`document.querySelector('.track-btn').click()`)
    await wait(100)
    assert.deepEqual(calls, ['startTextCapture', 'pause'])
    const labels = await evaluate(
      `[...document.querySelectorAll('.content-filters input,.content-filters select')].every(e => !!e.closest('label'))`,
    )
    assert.equal(labels, true)
    win.setSize(900, 780)
    await wait(100)
    assert.equal(
      await evaluate(`document.documentElement.scrollWidth <= innerWidth`),
      true,
    )
    const screenshot = path.join(temporary, 'typing-review.png')
    fs.writeFileSync(screenshot, (await win.webContents.capturePage()).toPNG())
    win.webContents.setZoomFactor(1.25)
    await wait(100)
    assert.equal(
      await evaluate(`document.documentElement.scrollWidth <= innerWidth`),
      true,
    )
    assert.deepEqual(errors, [])
    console.log(
      JSON.stringify({
        ok: true,
        screenshot,
        checks: [
          'clipboard shortcut and visible source/destination',
          'paste-edit diff',
          'actual-typing default',
          'historical counter correction',
          'observed hidden',
          'raw-only input',
          'key pagination',
          'individual key filter',
          'app filter',
          'search keyboard input',
          'AI separation',
          'live keys',
          'one recording control',
          'labels',
          '900px layout',
          '125% zoom',
        ],
      }),
    )
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})
