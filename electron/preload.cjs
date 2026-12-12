const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('traceDesktop', {
  platform: process.platform,
  isDesktop: true,
  getResearch: () => ipcRenderer.invoke('trace:getResearch'),
  getTypingHistory: (request) =>
    ipcRenderer.invoke('trace:getTypingHistory', request),
  onKey: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('trace:key', handler)
    return () => ipcRenderer.removeListener('trace:key', handler)
  },
  updateProfile: (values) => ipcRenderer.invoke('trace:updateProfile', values),
  exportResearch: (selection) =>
    ipcRenderer.invoke('trace:exportResearch', selection),
  setTracking: (enabled) => ipcRenderer.invoke('trace:setTracking', enabled),
  setAppText: (enabled) => ipcRenderer.invoke('trace:setAppText', enabled),
  requestCapturePermission: () =>
    ipcRenderer.invoke('trace:requestCapturePermission'),
  repairAccessibility: () => ipcRenderer.invoke('trace:repairAccessibility'),
  startTextCapture: () => ipcRenderer.invoke('trace:startTextCapture'),
  restartCapture: () => ipcRenderer.invoke('trace:restartCapture'),
  setTyping: (enabled) => ipcRenderer.invoke('trace:setTyping', enabled),
  onTyped: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('trace:typed', handler)
    return () => ipcRenderer.removeListener('trace:typed', handler)
  },
  getTracking: () => ipcRenderer.invoke('trace:getTracking'),
  getSessionData: () => ipcRenderer.invoke('trace:getSessionData'),
  listLogDays: () => ipcRenderer.invoke('trace:listLogDays'),
  getLogDay: (dayKey) => ipcRenderer.invoke('trace:getLogDay', dayKey),
  onDayChanged: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('trace:dayChanged', handler)
    return () => ipcRenderer.removeListener('trace:dayChanged', handler)
  },
  saveSessionPartial: (partial) =>
    ipcRenderer.invoke('trace:saveSessionPartial', partial),
  clearSessionData: () => ipcRenderer.invoke('trace:clearSessionData'),
  getClipboardHistory: () => ipcRenderer.invoke('trace:getClipboardHistory'),
  clearClipboardHistory: () =>
    ipcRenderer.invoke('trace:clearClipboardHistory'),
  openAccessibilitySettings: () =>
    ipcRenderer.invoke('trace:openAccessibility'),
  refreshPermissions: () => ipcRenderer.invoke('trace:refreshPermissions'),
  readClipboardNow: () => ipcRenderer.invoke('trace:readClipboardNow'),
  recordClipboardEvent: (payload) =>
    ipcRenderer.invoke('trace:recordClipboardEvent', payload),
  writeClipboardText: (text) =>
    ipcRenderer.invoke('trace:writeClipboardText', text),
  onActivity: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('trace:activity', handler)
    return () => ipcRenderer.removeListener('trace:activity', handler)
  },
  onClipboard: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('trace:clipboard', handler)
    return () => ipcRenderer.removeListener('trace:clipboard', handler)
  },
  onStatus: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('trace:status', handler)
    return () => ipcRenderer.removeListener('trace:status', handler)
  },
})
