const { app, BrowserWindow, ipcMain } = require('electron')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..'),
  temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-ui-smoke-'))
app.setPath('userData', temporary)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
app.whenReady().then(async () => {
  const errors = []
  const status = {
    tracking: false,
    accessibility: true,
    typingEnabled: false,
    typingState: 'off',
    appTextEnabled: false,
    appTextState: 'off',
  }
  ipcMain.handle('trace:getTracking', () => status)
  ipcMain.handle('trace:getSessionData', () => ({
    dayKey: '2026-11-21',
    activityEvents: [],
    clipboardEvents: [],
    contentChunks: [],
    trackingOn: false,
  }))
  ipcMain.handle('trace:listLogDays', () => [])
  ipcMain.handle('trace:getResearch', () => ({
    profile: { id: 'fixture', email: null, full_name: null },
    events: 12,
    sessions: 2,
  }))
  ipcMain.handle('trace:updateProfile', () => ({ ok: true }))
  ipcMain.handle('trace:exportResearch', () => ({ ok: false, canceled: true }))
  const win = new BrowserWindow({
    width: 1180,
    height: 900,
    show: false,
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
  try {
    await win.loadFile(path.join(root, 'dist/index.html'))
    await wait(200)
    await win.webContents.executeJavaScript(
      `Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Capture options')).click()`,
    )
    await wait(150)
    const ui = await win.webContents.executeJavaScript(`(() => {
      const section = document.querySelector('.research-settings');
      const labels = [...section.querySelectorAll('input')].every(input => document.querySelector('label[for="' + input.id + '"]'));
      section.querySelectorAll('details').forEach(d => d.open = true);
      section.scrollIntoView();
      return { text: section.innerText, labels, width: document.documentElement.scrollWidth, viewport: innerWidth };
    })()`)
    assert.ok(ui.text.includes('12 events across 2 sessions'))
    assert.ok(ui.labels)
    assert.ok(ui.width <= ui.viewport)
    await wait(100)
    const screenshot = path.join(temporary, 'research-settings.png')
    fs.writeFileSync(screenshot, (await win.webContents.capturePage()).toPNG())
    await win.webContents.executeJavaScript(
      `Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Export research CSVs').click()`,
    )
    await wait(100)
    assert.ok(
      await win.webContents.executeJavaScript(
        `document.querySelector('.research-settings [role=status]').textContent.includes('canceled')`,
      ),
    )
    assert.ok(!ui.text.includes('Detailed browser capture'))
    assert.ok(!ui.text.includes('Connection code'))
    assert.deepEqual(errors, [])
    console.log(
      JSON.stringify({
        ok: true,
        screenshot,
        checks: [
          'app-only settings',
          'labels',
          'no horizontal overflow',
          'export cancel feedback',
        ],
      }),
    )
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})
