import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  shell,
  systemPreferences,
} from 'electron'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import { exportPeriod, inPeriod } from './log-export.mjs'
import { ResearchStore } from './research-store.mjs'
import { chunkResearchEvents } from './research-capture.mjs'
import {
  conversationSources,
  detectConversationTurns,
  splitChatGPTTranscript,
} from './conversations.mjs'
import { localDay } from './daily-logs.mjs'
import { readTypingHistory } from './typing-history.mjs'
import { PasteTracker } from './paste-tracker.mjs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  classifyClipboardContent,
  classifyKind,
  getBrowserTab,
  getFrontmost,
  helperPath,
  isAiSource,
  isBrowserApp,
  isNoiseApp,
  isSelfApp,
  isWhatsAppContext,
  normalizeTitle,
  privacyPauseLabel,
  shouldSkipContentCapture,
  stableFocusKey,
} from './focus.mjs'
import {
  loadSessionStore,
  listLogDays,
  loadLogDay,
  saveSessionStore,
} from './store.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const isDev = !app.isPackaged
const require = createRequire(import.meta.url)
let nativeCapture = null
let nativeGeneration = 0
const repairAccessibilityFlag = '--repair-trace-accessibility'
let permissionRepairPending = false
let focusGeneration = 0
let focusPollRunning = false
let storageIssue = ''
let storageReadBlocked = false
let researchStore = null
let researchIssue = ''
let researchClosing = false

function research(action) {
  try {
    return action(researchStore)
  } catch (error) {
    researchIssue = String(error.message || error)
    return null
  }
}

function recordResearch(event) {
  if (trackingEnabled && researchStore && !researchIssue && !researchClosing)
    research((store) => store.record(event))
}

function recordResearchChunk(chunk, previous) {
  for (const event of chunkResearchEvents(chunk, previous))
    recordResearch(event)
}

let mainWindow = null

let pollTimer = null

let watchProcess = null

let saveTimer = null

let typingEnabled = false
let typingState = 'off'
let appTextEnabled = false
let appTextState = 'off'
let nativeHealth = {}
let lastHealthJson = ''
let trackingEnabled = false

let lastSignature = ''

let focusStartedMs = 0

let currentEvent = null

let canReadFocus = false
let failStreak = 0

let processedChangeCount = -1
let lastObservedText = ''
let lastCopyEmitMs = 0
let lastPasteEmitMs = 0
let ignoreNextText = ''
let clipSeq = 0

let clipboardHistory = []

let activityHistory = []

let contentChunks = []
const pasteTracker = new PasteTracker()
const recentPasteChanges = new Map()
const researchFields = new Map()

let sessionStartedMs = null
let sessionDay = localDay()

let lastCopiedContext = null

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 880,
    minHeight: 560,
    show: false,
    title: 'Trace',
    backgroundColor: '#f6f7f9',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 18 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (isDev) {
    mainWindow.loadURL(
      process.env.VITE_DEV_SERVER_URL ?? 'http://127.0.0.1:5173',
    )
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

function axApiSaysTrusted() {
  if (process.platform !== 'darwin') return true
  try {
    return systemPreferences.isTrustedAccessibilityClient(false)
  } catch {
    return false
  }
}

function permissionOk() {
  return axApiSaysTrusted()
}

let lastPermissionPromptMs = 0
function ensureCapturePermissions({ openSettings = false } = {}) {
  if (process.platform !== 'darwin') return axApiSaysTrusted()
  const trusted = axApiSaysTrusted()
  const now = Date.now()

  if (!trusted && now - lastPermissionPromptMs > 15_000) {
    lastPermissionPromptMs = now
    try {
      systemPreferences.isTrustedAccessibilityClient(true)
    } catch {}
  }
  if (openSettings && !trusted) {
    void shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
    )
  }
  return trusted
}

function formatClock(d = new Date()) {
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

function getSessionSnapshot() {
  return {
    version: 1,
    dayKey: sessionDay,
    sessionStartedMs,
    trackingOn: trackingEnabled,
    capturePreferences: { typing: typingEnabled, appText: appTextEnabled },
    clipboardEvents: clipboardHistory,
    activityEvents: activityHistory,
    contentChunks,
    savedAt: Date.now(),
  }
}

function persistSessionNow() {
  if (storageReadBlocked) return { ok: false }
  const result = saveSessionStore(getSessionSnapshot())
  const nextIssue = result.ok
    ? storageIssue === 'recovered'
      ? 'recovered'
      : ''
    : 'save'
  if (nextIssue !== storageIssue) {
    storageIssue = nextIssue
    sendStatus()
  }
  return result
}

function ensureCurrentDay() {
  const today = localDay()
  if (today === sessionDay) return true
  if (currentEvent) {
    const midnight = new Date(sessionDay + 'T00:00:00')
    midnight.setDate(midnight.getDate() + 1)
    upsertActivity({
      ...currentEvent,
      dwellSec: Math.max(
        currentEvent.dwellSec,
        Math.round((midnight.getTime() - focusStartedMs) / 1000),
      ),
      active: false,
    })
  }
  const result = persistSessionNow()
  if (!result.ok) return false
  const saved = result.session
  focusGeneration += 1
  sessionDay = today
  researchFields.clear()
  clipboardHistory = saved.clipboardEvents
  activityHistory = saved.activityEvents
  contentChunks = saved.contentChunks
  sessionStartedMs =
    saved.sessionStartedMs ?? (trackingEnabled ? Date.now() : null)
  currentEvent = null
  lastSignature = ''
  focusStartedMs = 0
  lastObservedText = ''
  processedChangeCount = -1
  ignoreNextText = ''
  if (trackingEnabled) startClipboardWatchProcess()
  mainWindow?.webContents.send('trace:dayChanged', getSessionSnapshot())
  schedulePersist()
  return true
}

function schedulePersist() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    persistSessionNow()
  }, 700)
}

function expandCombinedChatRows(chunks) {
  const ids = new Set(chunks.map((chunk) => chunk.id))
  return chunks.flatMap((chunk) => {
    if (
      chunk.captureMethod !== 'conversation' ||
      chunk.conversationProvider !== 'ChatGPT'
    )
      return [chunk]
    const role =
      chunk.label === 'user_message'
        ? 'user'
        : chunk.label === 'ai_reply'
          ? 'assistant'
          : undefined
    const turns = splitChatGPTTranscript(chunk.text, role)
    if (!turns.length) return [chunk]
    return turns
      .map((turn, index) => ({
        ...chunk,
        id: `${chunk.id}:turn:${index}`,
        label: turn.role === 'assistant' ? 'ai_reply' : 'user_message',
        text: turn.text,
        ...computeTextStats(turn.text),
      }))
      .filter((turn) => !ids.has(turn.id))
      .reverse()
  })
}

function hydrateFromDisk() {
  let stored
  try {
    stored = loadSessionStore()
  } catch {
    storageIssue = 'read'
    storageReadBlocked = true
    trackingEnabled = false
    return
  }
  if (stored.recovered) storageIssue = 'recovered'
  if (stored.saveFailed) storageIssue = 'save'
  sessionDay = stored.dayKey || localDay()
  clipboardHistory = stored.clipboardEvents || []
  activityHistory = (stored.activityEvents || []).map((event) => ({
    ...event,
    active: false,
  }))
  contentChunks = expandCombinedChatRows(stored.contentChunks || [])
  sessionStartedMs = stored.sessionStartedMs
  trackingEnabled =
    typeof stored.trackingOn === 'boolean' ? stored.trackingOn : false
  let capturePreferences = stored.capturePreferences
  if (!capturePreferences && !stored.recovered) {
    try {
      const previous = JSON.parse(
        fs.readFileSync(
          path.join(app.getPath('userData'), 'capture-health.json'),
          'utf8',
        ),
      )
      if (previous.tracking === true)
        capturePreferences = {
          typing: previous.typingEnabled === true,
          appText: previous.appTextEnabled === true,
        }
    } catch {}
  }
  typingEnabled = trackingEnabled && capturePreferences?.typing === true
  appTextEnabled = trackingEnabled && capturePreferences?.appText === true
}

function saveCaptureHealth() {
  const health = {
    tracking: trackingEnabled,
    typingEnabled,
    typingState,
    appTextEnabled,
    appTextState,
    helperRunning: Boolean(watchProcess),
    helperPath: helperPath(),
    appAccessibility: axApiSaysTrusted(),
    ...nativeHealth,
  }
  const json = JSON.stringify(health)
  if (json === lastHealthJson) return
  lastHealthJson = json
  try {
    fs.writeFileSync(
      path.join(app.getPath('userData'), 'capture-health.json'),
      JSON.stringify({ ...health, updatedAt: Date.now() }, null, 2),
    )
  } catch {}
}

function sendStatus(extra = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) return
  saveCaptureHealth()
  mainWindow.webContents.send('trace:status', {
    tracking: trackingEnabled,
    accessibility: axApiSaysTrusted(),
    typingEnabled,
    typingState: trackingEnabled ? typingState : 'off',
    appTextEnabled,
    appTextState: trackingEnabled ? appTextState : 'off',
    nativeHealth,
    typingApp: nativeHealth.typingApp,
    lastKeyAtMs: nativeHealth.lastKeyAtMs,
    storageIssue,
    researchIssue,
    sessionStartedMs,
    clipboardUnavailable: nativeHealth.clipboardHelperUnavailable === true,
    ...extra,
  })
}

function upsertActivity(event) {
  const idx = activityHistory.findIndex((e) => e.id === event.id)
  const isNew = idx < 0
  if (isNew)
    recordResearch({
      event_type: event.url ? 'navigate' : 'focus',
      url: event.url || null,
    })
  if (idx >= 0) {
    activityHistory[idx] = event
  } else {
    activityHistory.unshift(event)
  }

  if (isNew || event.active === false) {
    schedulePersist()
  }
}

function sendActivity(event) {
  upsertActivity(event)
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('trace:activity', event)
}

function upsertAndSendClipboard(event) {
  if (localDay(event.atMs) !== sessionDay) return
  const id = `chunk-${event.id}`
  const sourceHint =
    event.action === 'paste' && event.targetApp
      ? `Copied in ${event.sourceApp} → Pasted in ${event.targetApp}`
      : `${event.sourceApp}${event.sourceTitle ? ` · ${event.sourceTitle}` : ''}`
  const chunk = {
    id,
    text: event.text,
    originalText: event.originalText ?? event.text,
    label: event.provenance,
    startedAt: event.at,
    atMs: event.atMs,
    dwellSec: 0,
    charCount: event.charCount,
    wordCount: event.wordCount,
    sourceApp: event.sourceApp,
    sourceTitle: event.sourceTitle,
    sourceUrl: event.sourceUrl,
    sourceHint,
    captureMethod: 'clipboard',
  }
  contentChunks = [
    { ...chunk, editTracking: event.editTracking },
    ...contentChunks.filter((item) => item.id !== id),
  ]

  const idx = clipboardHistory.findIndex((c) => c.id === event.id)
  const previous = clipboardHistory[idx]
  if (!previous || previous.text !== event.text)
    recordResearch({
      event_type: previous ? 'change' : event.action,
      url:
        (event.action === 'paste' ? event.targetUrl : event.sourceUrl) || null,
      event_value: previous ? 'modified_after_paste' : event.text,
      event_state: event.text,
      event_id: previous ? undefined : `desktop-${event.id}`,
    })
  if (idx >= 0) {
    clipboardHistory[idx] = event
  } else {
    clipboardHistory.unshift(event)
  }
  schedulePersist()
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('trace:clipboard', event)
}

function dwellSecSince(startMs) {
  return Math.max(0, Math.round((Date.now() - startMs) / 1000))
}

function computeTextStats(text = '') {
  const trimmed = text.trim()
  const charCount = text.length
  const wordCount = trimmed ? trimmed.split(/\s+/).length : 0
  const lineCount = text ? text.split(/\r\n|\r|\n/).length : 0
  return { charCount, wordCount, lineCount }
}

function getImmediateContext(hintApp = '', hintWindow = '') {
  let rawApp = hintApp || currentEvent?.appName || 'Mac'
  let rawWindow = hintWindow || currentEvent?.title || ''
  let appName = rawApp
  let windowTitle = rawWindow

  if (isSelfApp(rawApp, rawWindow)) {
    appName = 'Trace'
    windowTitle = rawWindow || 'Trace'
  }

  const activeTitle = currentEvent?.title
  const sameWindow =
    !hintWindow ||
    (activeTitle &&
      normalizeTitle(hintWindow).includes(normalizeTitle(activeTitle)))
  const url =
    currentEvent?.appName === rawApp && sameWindow
      ? currentEvent.url
      : undefined
  const title = windowTitle || appName
  const kind = isSelfApp(rawApp, rawWindow) ? 'app' : classifyKind(rawApp)

  return { rawApp, appName, title, url, kind }
}

function recordCopyEvent({
  hintApp = '',
  hintWindow = '',
  hintText = '',
  hintHasImage = false,
  changeCount = -1,
}) {
  if (!trackingEnabled) return

  const nowMs = Date.now()
  if (changeCount >= 0) {
    if (changeCount === processedChangeCount) return
    processedChangeCount = changeCount
  }

  const finalText = hintText || ''
  const hasImage = Boolean(hintHasImage)

  if (!finalText.trim() && !hasImage) return

  if (ignoreNextText && finalText === ignoreNextText) {
    ignoreNextText = ''
    lastObservedText = finalText
    return
  }

  if (nowMs - lastCopyEmitMs < 120 && finalText === lastObservedText) {
    return
  }

  lastObservedText = finalText
  lastCopyEmitMs = nowMs

  const ctx = getImmediateContext(hintApp, hintWindow)

  if (shouldSkipContentCapture(ctx.appName, ctx.title, ctx.url || '')) {
    const pause = privacyPauseLabel(ctx.appName, ctx.title, ctx.url || '')
    sendStatus({ reason: 'privacy', privacyLabel: pause || 'Not recorded' })
    return
  }
  const displayText = finalText || '[Image copied]'
  const stats = computeTextStats(finalText)
  const contentType = classifyClipboardContent(finalText, hasImage, ctx.appName)
  const provenance = isAiSource(ctx.appName, ctx.title, ctx.url)
    ? 'ai'
    : 'paste'
  const at = formatClock(new Date(nowMs))

  clipSeq += 1
  const eventId = `clip-copy-${nowMs}-${clipSeq}`

  const eventObj = {
    id: eventId,
    action: 'copy',
    clipboardChangeCount: changeCount >= 0 ? changeCount : undefined,
    at,
    atMs: nowMs,
    text: displayText,
    charCount: stats.charCount,
    wordCount: stats.wordCount,
    lineCount: stats.lineCount,
    contentType,
    provenance,
    sourceApp: ctx.appName,
    sourceTitle: ctx.title,
    sourceUrl: ctx.url,
    sourceKind: ctx.kind,
    formats: hasImage ? ['image/png'] : ['text/plain'],
  }

  lastCopiedContext = { ...eventObj }
  upsertAndSendClipboard(eventObj)

  void (async () => {
    let resolvedApp = hintApp
    let resolvedWin = hintWindow
    if (!resolvedApp) {
      const front = await getFrontmost()
      if (front?.appName) {
        resolvedApp = front.appName
        resolvedWin = front.windowTitle || ''
      }
    }
    if (!resolvedApp) return

    let appName = resolvedApp
    let title = resolvedWin || resolvedApp
    let url = eventObj.sourceUrl

    if (isSelfApp(resolvedApp, resolvedWin)) {
      appName = 'Trace'
      title = resolvedWin || 'Trace'
    } else if (isBrowserApp(resolvedApp)) {
      const tab = await getBrowserTab(resolvedApp)
      if (tab) {
        if (tab.tabTitle) title = tab.tabTitle
        if (tab.url) url = tab.url
      }
    }

    const updatedProvenance = isAiSource(appName, title, url) ? 'ai' : 'paste'
    const updated = {
      ...eventObj,
      sourceApp: appName,
      sourceTitle: title,
      sourceUrl: url || undefined,
      sourceKind: isSelfApp(resolvedApp, resolvedWin)
        ? 'app'
        : classifyKind(resolvedApp),
      provenance: updatedProvenance,
    }
    if (lastCopiedContext?.id === eventId) {
      lastCopiedContext = updated
    }
    upsertAndSendClipboard(updated)
    for (const paste of clipboardHistory.filter(
      (event) => event.sourceCopyId === eventId,
    )) {
      const edited = paste.provenance === 'modified_after_paste'
      upsertAndSendClipboard({
        ...paste,
        sourceApp: updated.sourceApp,
        sourceTitle: updated.sourceTitle,
        sourceUrl: updated.sourceUrl,
        sourceKind: updated.sourceKind,
        provenance: edited ? paste.provenance : updated.provenance,
        originalProvenance: paste.originalProvenance
          ? updated.provenance
          : undefined,
      })
    }
  })()
}

function recordPasteEvent({
  hintApp = '',
  hintWindow = '',
  hintText = '',
  hintHasImage = false,
  nativePasteId = '',
  changeCount = -1,
}) {
  if (!trackingEnabled) return

  const nowMs = Date.now()
  if (nativePasteId) {
    const linked = clipboardHistory.find(
      (event) => event.nativePasteId === nativePasteId,
    )
    if (linked) return linked
  }

  const normalizePaste = (value) => String(value || '').replace(/\r\n?/g, '\n')
  const copy = lastCopiedContext
  const exactText =
    copy && hintText && normalizePaste(copy.text) === normalizePaste(hintText)
  const sameClipboard =
    copy &&
    changeCount >= 0 &&
    copy.clipboardChangeCount === changeCount &&
    (!hintText || exactText)
  const source = sameClipboard || (changeCount < 0 && exactText) ? copy : null
  const finalText = hintText || (sameClipboard ? copy.text : '')
  const hasImage = Boolean(hintHasImage)

  if (!finalText.trim() && !hasImage) return

  const targetCtx = getImmediateContext(hintApp, hintWindow)
  if (
    shouldSkipContentCapture(
      targetCtx.appName,
      targetCtx.title,
      targetCtx.url || '',
    ) ||
    (source &&
      shouldSkipContentCapture(
        source.sourceApp || '',
        source.sourceTitle || '',
        source.sourceUrl || '',
      ))
  ) {
    const pause = privacyPauseLabel(
      targetCtx.appName,
      targetCtx.title,
      targetCtx.url || '',
    )
    sendStatus({ reason: 'privacy', privacyLabel: pause || 'Not recorded' })
    return
  }
  const duplicate = clipboardHistory.find(
    (event) =>
      event.action === 'paste' &&
      event.targetApp === targetCtx.appName &&
      (event.targetTitle === targetCtx.title ||
        event.targetTitle === event.targetApp ||
        targetCtx.title === targetCtx.appName) &&
      normalizePaste(event.originalText ?? event.text) ===
        normalizePaste(finalText) &&
      nowMs - event.atMs < (nativePasteId ? 1000 : 250) &&
      (!nativePasteId ||
        !event.nativePasteId ||
        event.nativePasteId === nativePasteId),
  )
  if (duplicate) {
    if (
      (nativePasteId && !duplicate.nativePasteId) ||
      (source && duplicate.sourceApp === 'Unknown source')
    ) {
      const updated = {
        ...duplicate,
        nativePasteId: nativePasteId || duplicate.nativePasteId,
        ...(source
          ? {
              sourceApp: source.sourceApp,
              sourceTitle: source.sourceTitle,
              sourceUrl: source.sourceUrl,
              sourceKind: source.sourceKind,
              sourceCopyId: source.id,
              provenance:
                duplicate.provenance === 'modified_after_paste'
                  ? duplicate.provenance
                  : source.provenance,
              originalProvenance: duplicate.originalProvenance
                ? source.provenance
                : undefined,
            }
          : {}),
      }
      upsertAndSendClipboard(updated)
      return updated
    }
    return duplicate
  }
  const displayText = finalText || '[Image pasted]'

  const stats = computeTextStats(finalText)
  const sourceApp = source?.sourceApp || 'Unknown source'
  const sourceTitle = source?.sourceTitle || ''
  const sourceUrl = source?.sourceUrl
  const sourceKind = source?.sourceKind
  const contentType =
    source?.contentType ||
    classifyClipboardContent(finalText, hasImage, sourceApp)
  const provenance = source?.provenance || 'paste'

  const at = formatClock(new Date(nowMs))
  clipSeq += 1
  const eventId = `clip-paste-${nowMs}-${clipSeq}`

  const eventObj = {
    id: eventId,
    nativePasteId: nativePasteId || undefined,
    action: 'paste',
    at,
    atMs: nowMs,
    text: displayText,
    charCount: stats.charCount,
    wordCount: stats.wordCount,
    lineCount: stats.lineCount,
    contentType,
    provenance,
    sourceApp,
    sourceTitle,
    sourceUrl,
    sourceKind,
    sourceCopyId: source?.id,
    targetApp: targetCtx.appName,
    targetTitle: targetCtx.title,
    targetUrl: targetCtx.url,
    targetKind: targetCtx.kind,
    formats: source?.formats ?? (hasImage ? ['image/png'] : ['text/plain']),
  }

  upsertAndSendClipboard(eventObj)
  return eventObj
}

function applyPasteUpdates(updates) {
  for (const update of updates) {
    const event = clipboardHistory.find((item) => item.id === update.eventId)
    if (!event || event.action !== 'paste') continue
    if (update.trackingLost) {
      upsertAndSendClipboard({ ...event, editTracking: 'unavailable' })
      continue
    }
    const originalProvenance =
      event.originalProvenance ||
      (event.provenance === 'modified_after_paste' ? 'paste' : event.provenance)
    upsertAndSendClipboard({
      ...event,
      text: update.text,
      originalText: update.originalText,
      originalProvenance,
      provenance: update.edited ? 'modified_after_paste' : originalProvenance,
      editedAtMs: update.edited ? Date.now() : undefined,
      editTracking: 'active',
      ...computeTextStats(update.text),
    })
  }
}

function recordFieldText(msg) {
  if (
    !trackingEnabled ||
    !typingEnabled ||
    typeof msg.fieldId !== 'string' ||
    msg.fieldId.length > 256 ||
    typeof msg.text !== 'string' ||
    msg.text.length > 32768 ||
    !msg.appName ||
    shouldSkipContentCapture(msg.appName, msg.windowTitle || '')
  )
    return
  const previous = researchFields.get(msg.fieldId)
  const snapshot = { captureMethod: 'typing', text: msg.text }
  recordResearchChunk(snapshot, previous)
  researchFields.set(msg.fieldId, snapshot)
  while (researchFields.size > 64)
    researchFields.delete(researchFields.keys().next().value)
  const updates = pasteTracker.observe(msg.fieldId, msg.text)
  recentPasteChanges.set(msg.fieldId, {
    atMs: Date.now(),
    ids: updates
      .filter((update) => !update.trackingLost)
      .map((update) => update.eventId),
  })
  while (recentPasteChanges.size > 64)
    recentPasteChanges.delete(recentPasteChanges.keys().next().value)
  applyPasteUpdates(updates)
}

function recordFieldPaste(msg) {
  if (
    !trackingEnabled ||
    !typingEnabled ||
    typeof msg.fieldId !== 'string' ||
    msg.fieldId.length > 256 ||
    typeof msg.id !== 'string' ||
    typeof msg.text !== 'string' ||
    msg.text.length > 32768 ||
    typeof msg.pastedText !== 'string' ||
    !msg.pastedText ||
    !msg.appName ||
    shouldSkipContentCapture(msg.appName, msg.windowTitle || '')
  )
    return
  const event = recordPasteEvent({
    hintApp: msg.appName,
    hintWindow: msg.windowTitle || '',
    hintText: msg.pastedText,
    nativePasteId: msg.id,
    changeCount: msg.changeCount,
  })
  if (!event) return
  const result = pasteTracker.track({
    eventId: event.id,
    fieldId: msg.fieldId,
    documentText: msg.text,
    pastedText: msg.pastedText,
    selectionLocation: msg.selectionLocation,
  })
  applyPasteUpdates(result.updates)
  const current = clipboardHistory.find((item) => item.id === event.id)
  const editTracking = result.tracked ? 'active' : 'unavailable'
  if (
    current &&
    (!current.originalText || current.editTracking !== editTracking)
  )
    upsertAndSendClipboard({
      ...current,
      originalText: current.originalText ?? msg.pastedText,
      editTracking,
    })
}

function recordTypingKey(msg) {
  if (
    !trackingEnabled ||
    !typingEnabled ||
    typeof msg.id !== 'string' ||
    msg.id.length > 256 ||
    typeof msg.fieldId !== 'string' ||
    msg.fieldId.length > 256 ||
    typeof msg.draftId !== 'string' ||
    msg.draftId.length > 256 ||
    !Number.isInteger(msg.keyCode) ||
    msg.keyCode < 0 ||
    msg.keyCode > 255 ||
    typeof msg.key !== 'string' ||
    msg.key.length > 256 ||
    !msg.appName ||
    shouldSkipContentCapture(msg.appName, msg.windowTitle || '')
  )
    return
  const modifiers = Array.isArray(msg.modifiers)
    ? msg.modifiers.filter((value) =>
        ['command', 'control', 'option', 'shift'].includes(value),
      )
    : []
  const time = Number.isFinite(msg.atMs) ? new Date(msg.atMs) : new Date()
  if (!Number.isFinite(time.getTime())) return
  const recorded =
    researchStore &&
    research((store) =>
      store.record({
        event_id: `key-${msg.id}`,
        event_type: 'keydown',
        version: 'v4-native-keys',
        event_time: time.toISOString(),
        event_value: JSON.stringify({
          keyCode: msg.keyCode,
          key: msg.key,
          modifiers,
          repeat: msg.repeat === true,
          draftId: msg.draftId,
          fieldId: msg.fieldId,
          appName: String(msg.appName).slice(0, 256),
          windowTitle: String(msg.windowTitle || '').slice(0, 2048),
        }),
      }),
    )
  if (recorded && typeof recorded === 'object') {
    nativeHealth.typingApp = String(msg.appName)
    nativeHealth.lastKeyAtMs = time.getTime()
    mainWindow?.webContents.send('trace:key', {
      ...msg,
      dayKey: sessionDay,
      atMs: time.getTime(),
      id: recorded.event_id,
      sequence: recorded.sequence,
      sessionId: recorded.session_id,
    })
  }
}

function recordTypedEvent(msg) {
  if (!trackingEnabled || !typingEnabled) return
  if (
    typeof msg.id !== 'string' ||
    typeof msg.text !== 'string' ||
    msg.text.length > 32768
  )
    return
  const appName = String(msg.appName || '')
  const title = String(msg.windowTitle || '')
  if (!appName || shouldSkipContentCapture(appName, title)) return
  const nativeDraft = typeof msg.draftId === 'string'
  if (
    msg.fieldId &&
    msg.fullField &&
    pasteTracker.fields.get(msg.fieldId) !== msg.text
  )
    recordFieldText(msg)
  const change = recentPasteChanges.get(msg.fieldId)
  if (!nativeDraft && change?.ids.length && Date.now() - change.atMs < 500)
    return
  const linkedField = msg.fieldId && pasteTracker.hasField(msg.fieldId)
  const displayText =
    linkedField && !nativeDraft && typeof msg.typedText === 'string'
      ? msg.typedText
      : msg.text
  if (linkedField && !nativeDraft && typeof msg.typedText !== 'string') return
  const id = `typed-${msg.id}`
  const previous = contentChunks.find((chunk) => chunk.id === id)
  if (previous?.preserveOnClear || (!displayText.trim() && !previous)) return
  const nowMs = Date.now()
  const baseText =
    (!linkedField || nativeDraft) &&
    typeof msg.baseText === 'string' &&
    msg.baseText.length > 0
      ? msg.baseText
      : previous?.baseText
  const originalText = previous?.originalText ?? baseText ?? previous?.text
  const chunk = {
    id,
    text: displayText,
    label: 'own',
    captureMethod: 'typing',
    captureMode: msg.captureMode === 'keyboard' ? 'keyboard' : 'field',
    ...(typeof msg.draftId === 'string'
      ? { typingSessionId: msg.draftId }
      : {}),
    ...(Number.isInteger(msg.keyCount) && msg.keyCount >= 0
      ? { keyCount: msg.keyCount }
      : {}),
    ...(msg.preserveOnClear === true && displayText.trim()
      ? { preserveOnClear: true }
      : {}),
    startedAt: previous?.startedAt || formatClock(new Date(nowMs)),
    atMs: previous?.atMs || nowMs,
    dwellSec: 0,
    ...((!linkedField || nativeDraft) && originalText !== undefined
      ? { originalText, ...(baseText !== undefined ? { baseText } : {}) }
      : {}),
    ...computeTextStats(displayText),
    sourceApp: appName,
    sourceTitle: title,
    sourceHint: `Typed in ${appName}${title ? ` · ${title}` : ''}`,
  }
  if (!msg.fullField || !msg.fieldId) recordResearchChunk(chunk, previous)
  contentChunks = [chunk, ...contentChunks.filter((item) => item.id !== id)]
  schedulePersist()
  mainWindow?.webContents.send('trace:typed', chunk)
}

function recordAppTextEvent(msg) {
  if (!trackingEnabled || !appTextEnabled) return
  const appName = String(msg.appName || '')
  const title = String(msg.windowTitle || '')
  const sourceUrl =
    typeof msg.url === 'string'
      ? msg.url
      : typeof msg.conversation?.pageUrl === 'string'
        ? msg.conversation.pageUrl
        : undefined
  if (
    !appName ||
    appName === 'Trace' ||
    shouldSkipContentCapture(appName, title, sourceUrl || '')
  )
    return
  const turns = msg.conversation
    ? detectConversationTurns(msg.conversation)
    : []
  if (turns.length) {
    const nowMs = Date.now()
    const changed = []
    for (const turn of turns) {
      const index = contentChunks.findIndex((chunk) => chunk.id === turn.id)
      const previous = contentChunks[index]
      if (previous?.text === turn.text) continue
      const chunk = {
        id: turn.id,
        text: turn.text,
        label: turn.role === 'assistant' ? 'ai_reply' : 'user_message',
        captureMethod: 'conversation',
        conversationProvider: turn.provider,
        sourceApp: appName,
        sourceTitle: title,
        sourceUrl,
        ...(previous
          ? {
              baseText: previous.text,
              originalText: previous.originalText ?? previous.text,
            }
          : {}),
        startedAt: previous?.startedAt || formatClock(new Date(nowMs)),
        atMs: previous?.atMs ?? nowMs,
        dwellSec: 0,
        ...computeTextStats(turn.text),
      }
      recordResearchChunk(chunk, previous)
      if (index < 0) contentChunks.unshift(chunk)
      else contentChunks[index] = chunk
      changed.push(chunk)
    }
    if (changed.length) {
      schedulePersist()
      for (const chunk of changed)
        mainWindow?.webContents.send('trace:typed', chunk)
    }
    return
  }
  if (
    typeof msg.id !== 'string' ||
    typeof msg.text !== 'string' ||
    msg.text.length > 32768 ||
    !msg.text.trim()
  )
    return
  const id = `app-text-${msg.id}`
  const previous = contentChunks.find((chunk) => chunk.id === id)
  if (previous?.text === msg.text) return
  const nowMs = Date.now()
  const baseText =
    typeof msg.baseText === 'string' && msg.baseText.length > 0
      ? msg.baseText
      : previous && previous.text !== msg.text
        ? previous.text
        : previous?.baseText
  const changed = Boolean(baseText && baseText !== msg.text)
  const chunk = {
    id,
    text: msg.text,
    label: 'observed',
    captureMethod: 'app_text',
    startedAt: previous?.startedAt || formatClock(new Date(nowMs)),
    atMs: previous?.atMs || nowMs,
    dwellSec: 0,
    ...(changed
      ? { baseText, originalText: previous?.originalText || baseText }
      : {}),
    ...computeTextStats(msg.text),
    sourceApp: appName,
    sourceTitle: title,
    sourceUrl,
    sourceHint: `Observed in ${appName}${title ? ` · ${title}` : ''}`,
  }
  recordResearchChunk(chunk, previous)
  contentChunks = [chunk, ...contentChunks.filter((item) => item.id !== id)]
  schedulePersist()
  mainWindow?.webContents.send('trace:typed', chunk)
}

function handleCaptureMessage(msg) {
  if (!ensureCurrentDay()) return
  if (msg.type === 'captureStatus') {
    nativeHealth = {
      ...nativeHealth,
      accessibility: msg.accessibility === true,
      inProcess: msg.inProcess === true,
      processBundleId: msg.processBundleId || '',
    }
    sendStatus()
  } else if (msg.type === 'typingStatus' && typingEnabled) {
    typingState = msg.state
    nativeHealth = {
      ...nativeHealth,
      accessibility: msg.accessibility === true,
      inputMonitoring: msg.inputMonitoring === true,
      receivedEvents: msg.receivedEvents || 0,
      recordedEvents: msg.recordedEvents || 0,
      processBundleId: msg.processBundleId || '',
      inProcess: msg.inProcess === true,
    }
    if (typeof msg.appName === 'string') nativeHealth.typingApp = msg.appName
    sendStatus()
  } else if (msg.type === 'appTextStatus' && appTextEnabled) {
    appTextState = msg.state
    nativeHealth = {
      ...nativeHealth,
      accessibility: msg.accessibility === true,
    }
    sendStatus()
  } else if (msg.type === 'fieldPaste') {
    recordFieldPaste(msg)
  } else if (
    msg.type === 'fieldUnavailable' &&
    trackingEnabled &&
    typingEnabled &&
    typeof msg.fieldId === 'string'
  ) {
    applyPasteUpdates(pasteTracker.forgetField(msg.fieldId))
  } else if (
    msg.type === 'fieldReset' &&
    trackingEnabled &&
    typingEnabled &&
    typeof msg.fieldId === 'string'
  ) {
    researchFields.delete(msg.fieldId)
    recentPasteChanges.delete(msg.fieldId)
    pasteTracker.forgetField(msg.fieldId)
  } else if (msg.type === 'fieldText') {
    recordFieldText(msg)
  } else if (msg.type === 'appText') {
    recordAppTextEvent(msg)
  } else if (msg.type === 'typingKey') {
    recordTypingKey(msg)
  } else if (msg.type === 'typed') {
    recordTypedEvent(msg)
  } else if (msg.type === 'copy') {
    recordCopyEvent({
      hintApp: msg.appName || '',
      hintWindow: msg.windowTitle || '',
      hintText: msg.text || '',
      hintHasImage: Boolean(msg.hasImage),
      changeCount: typeof msg.changeCount === 'number' ? msg.changeCount : -1,
    })
  } else if (msg.type === 'paste') {
    recordPasteEvent({
      hintApp: msg.appName || '',
      hintWindow: msg.windowTitle || '',
      hintText: msg.text || '',
      hintHasImage: Boolean(msg.hasImage),
      changeCount: Number.isInteger(msg.changeCount) ? msg.changeCount : -1,
      nativePasteId: typeof msg.id === 'string' ? msg.id : '',
    })
  }
}

function startNativeCapture(requestPermissions) {
  typingState = typingEnabled ? 'starting' : 'off'
  appTextState = appTextEnabled ? 'starting' : 'off'
  nativeHealth = { backend: 'in_process', accessibility: axApiSaysTrusted() }
  if (!typingEnabled && !appTextEnabled) return
  if (requestPermissions && process.platform === 'darwin') {
    systemPreferences.isTrustedAccessibilityClient(true)
  }
  const generation = ++nativeGeneration
  try {
    const directory = app.isPackaged
      ? path.join(process.resourcesPath, 'trace-native')
      : path.join(__dirname, 'native')
    nativeCapture ??= require(path.join(directory, 'trace-capture.node'))
    nativeCapture.start(
      typingEnabled,
      appTextEnabled,
      (line) => {
        if (generation !== nativeGeneration || !trackingEnabled) return
        try {
          handleCaptureMessage(JSON.parse(line))
        } catch {}
      },
      conversationSources,
    )
  } catch (error) {
    typingState = typingEnabled ? 'unavailable' : 'off'
    appTextState = appTextEnabled ? 'unavailable' : 'off'
    nativeHealth = { ...nativeHealth, loadError: String(error) }
    sendStatus()
  }
}

function startClipboardWatchProcess(requestPermissions = false) {
  stopClipboardWatchProcess()
  try {
    const bin = helperPath()
    const args = ['--watch']
    const child = spawn(bin, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    watchProcess = child
    startNativeCapture(requestPermissions)

    child.stdout?.setEncoding?.('utf8')
    child.stderr?.on('data', () => {
      nativeHealth.helperReportedError = true
      sendStatus()
    })
    let buffer = ''
    child.stdout?.on('data', (chunk) => {
      if (watchProcess !== child) return
      buffer += chunk.toString('utf8')
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed) continue
        try {
          const msg = JSON.parse(trimmed)
          handleCaptureMessage(msg)
        } catch {}
      }
    })

    child.on('error', () => {
      if (watchProcess === child) {
        watchProcess = null
        nativeHealth.clipboardHelperUnavailable = true
        sendStatus()
      }
    })
    child.on('exit', () => {
      if (watchProcess === child) {
        watchProcess = null
        nativeHealth.clipboardHelperUnavailable = true
        sendStatus()
      }
    })
  } catch {
    watchProcess = null
    nativeHealth.clipboardHelperUnavailable = true
    sendStatus()
  }
}

function stopClipboardWatchProcess() {
  pasteTracker.clear()
  recentPasteChanges.clear()
  nativeGeneration += 1
  nativeCapture?.stop()
  if (watchProcess) {
    try {
      watchProcess.kill()
    } catch {}
    watchProcess = null
  }
}

async function readFocusSnapshot() {
  const front = await getFrontmost()
  if (!front?.appName) return null
  if (isNoiseApp(front.appName)) return null

  let appName = front.appName
  let windowTitle = front.windowTitle
  let tabTitle = ''
  let url = ''

  if (isSelfApp(appName, windowTitle)) {
    appName = 'Trace'
    windowTitle = windowTitle || 'Trace'
  }

  if (isBrowserApp(front.appName)) {
    const tab = await getBrowserTab(front.appName)
    if (tab) {
      tabTitle = tab.tabTitle
      url = tab.url
    }
  }

  if (isWhatsAppContext(appName, tabTitle || windowTitle, url)) {
    return null
  }

  const rawTitle = tabTitle || windowTitle || appName
  const title = normalizeTitle(rawTitle) || rawTitle
  const pause = privacyPauseLabel(appName, title, url)

  if (pause && !isWhatsAppContext(appName, title, url)) {
    return {
      appName,
      title: pause,
      detail: 'Content capture paused',
      kind: 'app',
      url: undefined,
      privacy: true,
      privacyLabel: pause,
      signature: stableFocusKey(appName, pause, ''),
    }
  }

  const detailParts = []
  if (isBrowserApp(front.appName)) {
    detailParts.push(front.appName)
    if (url) detailParts.push(url)
    else if (windowTitle && normalizeTitle(windowTitle) !== title) {
      detailParts.push(normalizeTitle(windowTitle) || windowTitle)
    }
  } else if (windowTitle && windowTitle !== appName) {
    detailParts.push(normalizeTitle(windowTitle) || windowTitle)
  } else {
    detailParts.push('Frontmost')
  }

  return {
    appName,
    title,
    detail: detailParts.join(' · '),
    kind: isSelfApp(front.appName, front.windowTitle)
      ? 'app'
      : classifyKind(front.appName),
    url: url || undefined,
    privacy: false,

    signature: stableFocusKey(appName, title, url),
  }
}

async function pollFocus() {
  if (
    focusPollRunning ||
    !trackingEnabled ||
    !mainWindow ||
    mainWindow.isDestroyed()
  )
    return
  if (!ensureCurrentDay()) return
  const generation = focusGeneration
  focusPollRunning = true
  let snap
  try {
    snap = await readFocusSnapshot()
  } catch {
    snap = null
  } finally {
    focusPollRunning = false
  }

  if (!trackingEnabled || !ensureCurrentDay() || generation !== focusGeneration)
    return
  if (!snap) {
    failStreak += 1
    if (failStreak >= 3 && !canReadFocus) {
      sendStatus({ reason: 'accessibility' })
    }
    return
  }

  failStreak = 0
  if (!canReadFocus) {
    canReadFocus = true
  }
  sendStatus({
    reason: snap.privacy ? 'privacy' : 'ok',
    privacyLabel: snap.privacyLabel || undefined,
  })

  if (snap.signature === lastSignature) {
    if (currentEvent) {
      sendActivity({
        ...currentEvent,
        dwellSec: dwellSecSince(focusStartedMs),
        active: true,
      })
    }
    return
  }

  if (currentEvent) {
    sendActivity({
      ...currentEvent,
      dwellSec: dwellSecSince(focusStartedMs),
      active: false,
    })
  }

  lastSignature = snap.signature
  focusStartedMs = Date.now()
  currentEvent = {
    id: `live-${focusStartedMs}`,
    at: formatClock(new Date(focusStartedMs)),
    atMs: focusStartedMs,
    kind: snap.kind,
    title: snap.title,
    detail: snap.detail,
    appName: snap.appName,
    url: snap.url,
    dwellSec: 0,
    active: true,
  }
  sendActivity(currentEvent)
  sendStatus({ reason: 'ok' })
}

function ensurePolling() {
  if (!pollTimer) {
    void pollFocus()
    pollTimer = setInterval(() => {
      void pollFocus()
    }, 1000)
  }
}

function startTracking() {
  if (storageReadBlocked) return
  focusGeneration += 1
  trackingEnabled = true
  researchFields.clear()
  if (researchStore) research((store) => store.start())
  lastSignature = ''
  currentEvent = null
  focusStartedMs = 0
  failStreak = 0
  if (!sessionStartedMs) sessionStartedMs = Date.now()
  schedulePersist()
  sendStatus()
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  startClipboardWatchProcess(typingEnabled || appTextEnabled)
  ensurePolling()
}

function stopTracking() {
  focusGeneration += 1
  if (currentEvent && trackingEnabled) {
    sendActivity({
      ...currentEvent,
      dwellSec: dwellSecSince(focusStartedMs),
      active: false,
    })
  }
  trackingEnabled = false
  researchFields.clear()
  if (researchStore) research((store) => store.end())
  typingEnabled = false
  typingState = 'off'
  appTextEnabled = false
  appTextState = 'off'
  currentEvent = null
  lastSignature = ''
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  stopClipboardWatchProcess()
  schedulePersist()
  sendStatus()
}

ipcMain.handle('trace:setAppText', (_event, enabled) => {
  appTextEnabled = enabled === true && trackingEnabled
  schedulePersist()
  if (trackingEnabled) startClipboardWatchProcess(appTextEnabled)
  sendStatus()
  return { enabled: appTextEnabled, state: appTextState }
})

ipcMain.handle('trace:requestCapturePermission', () => {
  ensureCapturePermissions({ openSettings: true })
  if (trackingEnabled && (typingEnabled || appTextEnabled)) {
    startClipboardWatchProcess(true)
  }
  return { ok: true, accessibility: axApiSaysTrusted() }
})

ipcMain.handle('trace:repairAccessibility', () => {
  if (process.platform !== 'darwin' || !app.isPackaged) return { ok: false }
  if (axApiSaysTrusted()) {
    if (trackingEnabled && (typingEnabled || appTextEnabled))
      startClipboardWatchProcess()
    sendStatus()
    return { ok: true }
  }
  if (permissionRepairPending) return { ok: true }
  if (!persistSessionNow().ok) return { ok: false }

  permissionRepairPending = true
  app.relaunch({
    args: [
      ...process.argv.slice(1).filter((arg) => arg !== repairAccessibilityFlag),
      repairAccessibilityFlag,
    ],
  })
  app.quit()
  return { ok: true }
})

ipcMain.handle('trace:startTextCapture', () => {
  if (storageReadBlocked) return { tracking: false }
  typingEnabled = true
  appTextEnabled = true
  ensureCapturePermissions({ openSettings: true })
  if (!trackingEnabled) startTracking()
  else startClipboardWatchProcess()
  schedulePersist()
  sendStatus()
  return { tracking: trackingEnabled }
})

ipcMain.handle('trace:setTyping', (_event, enabled) => {
  researchFields.clear()
  typingEnabled = enabled === true && trackingEnabled
  schedulePersist()
  if (trackingEnabled) startClipboardWatchProcess(typingEnabled)
  sendStatus()
  return { enabled: typingEnabled, state: typingState }
})

ipcMain.handle('trace:setTracking', (_event, enabled) => {
  if (enabled) {
    if (!trackingEnabled || !watchProcess) startTracking()
  } else {
    stopTracking()
  }
  return {
    ok: true,
    tracking: trackingEnabled,
    accessibility: permissionOk(),
  }
})

ipcMain.handle('trace:getTracking', () => ({
  typingApp: nativeHealth.typingApp,
  lastKeyAtMs: nativeHealth.lastKeyAtMs,
  tracking: trackingEnabled,
  platform: process.platform,
  accessibility: axApiSaysTrusted(),
  typingEnabled,
  typingState,
  appTextEnabled,
  appTextState,
  sessionStartedMs,
  storageIssue,
  researchIssue,
  clipboardUnavailable: nativeHealth.clipboardHelperUnavailable === true,
}))

ipcMain.handle('trace:getResearch', () => ({
  ...researchStore?.status(),
  error: researchIssue,
}))

ipcMain.handle('trace:getTypingHistory', async (_event, request) => {
  try {
    if (!request || typeof request !== 'object')
      throw new Error('Choose a recording day.')
    return await readTypingHistory(
      path.join(app.getPath('userData'), 'research'),
      request.dayKey,
      request.draftId,
      request.offset ?? 0,
      request.keyQuery ?? '',
    )
  } catch (error) {
    return {
      error: String(error.message || error),
      sessions: [],
      keys: [],
      total: 0,
      offset: 0,
    }
  }
})
ipcMain.handle('trace:updateProfile', (_event, values) => {
  if (!values || typeof values !== 'object' || !researchStore)
    return { ok: false, error: 'Participant storage is unavailable.' }
  try {
    return { ok: true, profile: researchStore.updateProfile(values) }
  } catch (error) {
    return { ok: false, error: error.message }
  }
})
ipcMain.handle('trace:exportResearch', async (_event, selection) => {
  if (!researchStore || researchIssue)
    return {
      ok: false,
      error: researchIssue || 'Research storage is unavailable.',
    }
  const selected = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose where to save research records',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (selected.canceled) return { ok: false, canceled: true }

  const directory = path.join(
    selected.filePaths[0],
    `Trace-export-${Date.now()}`,
  )
  try {
    if (storageReadBlocked || !ensureCurrentDay())
      throw new Error('Daily logs are unavailable.')
    const period = exportPeriod(selection)
    function* days() {
      for (const key of listLogDays()) {
        if (key === sessionDay || !inPeriod(key, period)) continue
        const day = loadLogDay(key)
        if (!day) throw new Error('Could not read saved day ' + key)
        yield day
      }
      if (inPeriod(sessionDay, period)) yield getSessionSnapshot()
    }
    const counts = researchStore.export(directory, period, days())
    return { ok: true, directory, counts }
  } catch (error) {
    return { ok: false, error: 'Export failed: ' + error.message }
  }
})

ipcMain.handle('trace:getSessionData', () => {
  ensureCurrentDay()
  return getSessionSnapshot()
})
ipcMain.handle('trace:listLogDays', () => {
  ensureCurrentDay()
  return listLogDays()
})
ipcMain.handle('trace:getLogDay', (_event, dayKey) => {
  const log = loadLogDay(dayKey)
  return log
    ? { ...log, contentChunks: expandCombinedChatRows(log.contentChunks || []) }
    : log
})

ipcMain.handle('trace:saveSessionPartial', (_event, partial) => {
  if (!partial || typeof partial !== 'object') return { ok: false }
  if (!ensureCurrentDay() || (partial.dayKey && partial.dayKey !== sessionDay))
    return { ok: false }

  if (Array.isArray(partial.contentChunks)) {
    const typed = contentChunks.filter((chunk) => chunk.captureMethod)
    const incoming = partial.contentChunks.filter(
      (chunk) => !chunk.captureMethod,
    )
    contentChunks = [...typed, ...incoming].sort(
      (a, b) => (b.atMs || 0) - (a.atMs || 0),
    )
  }
  if (
    typeof partial.sessionStartedMs === 'number' ||
    partial.sessionStartedMs === null
  ) {
    sessionStartedMs = partial.sessionStartedMs
  }

  schedulePersist()
  return { ok: true }
})

ipcMain.handle('trace:getClipboardHistory', () => clipboardHistory)

ipcMain.handle('trace:clearClipboardHistory', () => {
  if (!ensureCurrentDay()) return { ok: false }
  clipboardHistory = []
  schedulePersist()
  return { ok: true }
})

ipcMain.handle('trace:clearSessionData', () => {
  if (!ensureCurrentDay()) return { ok: false }
  clipboardHistory = []
  activityHistory = []
  contentChunks = []
  sessionStartedMs = trackingEnabled ? Date.now() : null
  persistSessionNow()
  return { ok: true }
})

ipcMain.handle('trace:openAccessibility', async () => {
  if (process.platform === 'darwin') {
    await shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
    )
  }
  return { ok: true, accessibility: permissionOk() }
})

ipcMain.handle('trace:refreshPermissions', () => {
  if (trackingEnabled) ensurePolling()
  sendStatus()
  return { ok: true, accessibility: permissionOk(), tracking: trackingEnabled }
})

ipcMain.handle('trace:restartCapture', () => {
  if (trackingEnabled) startClipboardWatchProcess()
  sendStatus()
  return { ok: trackingEnabled && Boolean(watchProcess) }
})

ipcMain.handle('trace:readClipboardNow', async () => {
  return {
    text: lastObservedText,
    formats: ['text/plain'],
    hasImage: false,
    charCount: lastObservedText.length,
    wordCount: lastObservedText.trim()
      ? lastObservedText.trim().split(/\s+/).length
      : 0,
    lineCount: lastObservedText
      ? lastObservedText.split(/\r\n|\r|\n/).length
      : 0,
    appName: currentEvent?.appName || 'Mac',
    title: currentEvent?.title || 'Mac',
    url: currentEvent?.url,
  }
})

ipcMain.handle('trace:writeClipboardText', (_event, text) => {
  const str = typeof text === 'string' ? text : ''
  ignoreNextText = str
  lastObservedText = str
  clipboard.writeText(str)
  return { ok: true }
})

ipcMain.handle('trace:recordClipboardEvent', (_event, payload) => {
  if (!trackingEnabled || !payload || !ensureCurrentDay()) return { ok: false }
  const action = payload.action === 'paste' ? 'paste' : 'copy'
  if (action === 'paste') {
    recordPasteEvent({
      hintApp: 'Trace',
      hintWindow: payload.targetTitle || 'Trace',
      hintText: payload.text || '',
    })
  } else {
    recordCopyEvent({
      hintApp: 'Trace',
      hintWindow: payload.sourceTitle || 'Trace',
      hintText: payload.text || '',
      changeCount: -1,
    })
  }
  return { ok: true }
})

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })
  process.on('SIGTERM', () => app.quit())
  app.whenReady().then(() => {
    hydrateFromDisk()
    research(() => {
      researchStore = new ResearchStore(
        path.join(app.getPath('userData'), 'research'),
      )
    })

    const repairRequested =
      process.platform === 'darwin' &&
      app.isPackaged &&
      process.argv.includes(repairAccessibilityFlag)
    if (repairRequested && !axApiSaysTrusted()) {
      try {
        execFileSync(
          '/usr/bin/tccutil',
          ['reset', 'Accessibility', 'research.trace.app'],
          { timeout: 5000 },
        )
      } catch {
        dialog.showErrorBox(
          'Trace could not refresh Accessibility access',
          'In System Settings → Privacy & Security → Accessibility, remove Trace and add it again from Applications.',
        )
      }
    }
    createWindow()
    const dayTimer = setInterval(ensureCurrentDay, 1000)
    app.on('will-quit', () => clearInterval(dayTimer))
    if (trackingEnabled) {
      if (typingEnabled || appTextEnabled) {
        ensureCapturePermissions({ openSettings: !axApiSaysTrusted() })
      }
      startTracking()
    } else {
      sendStatus()
    }
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('before-quit', () => {
    researchClosing = true
    if (researchStore) research((store) => store.end('app closed'))
    if (currentEvent && trackingEnabled) {
      upsertActivity({
        ...currentEvent,
        dwellSec: dwellSecSince(focusStartedMs),
        active: false,
      })
    }
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    persistSessionNow()
    stopClipboardWatchProcess()
  })

  app.on('window-all-closed', () => {
    stopClipboardWatchProcess()
    persistSessionNow()
    app.quit()
  })
}
