/// <reference types="vite/client" />

import type {
  ActivityEvent,
  ClipboardEvent,
  TextChunk,
  LogDay,
  TypingKey,
} from './data/types'

interface TraceActivityEvent {
  id: string
  at: string
  kind: 'browser' | 'app' | 'file'
  title: string
  detail: string
  appName?: string
  url?: string
  atMs?: number
  dwellSec?: number
  active?: boolean
}

interface TraceStatus {
  researchIssue?: string
  typingApp?: string
  lastKeyAtMs?: number
  sessionStartedMs?: number | null
  storageIssue?: string
  clipboardUnavailable?: boolean
  appTextEnabled?: boolean
  appTextState?: string
  typingEnabled?: boolean
  typingState?: string
  tracking: boolean
  accessibility: boolean
  reason?: string
  privacyLabel?: string
}

interface TraceSessionData extends LogDay {
  version: number
  trackingOn: boolean
  savedAt: number | null
}

interface TraceDesktop {
  getTypingHistory: (request: {
    dayKey: string
    draftId?: string
    offset?: number
    keyQuery?: string
  }) => Promise<{
    sessions: TextChunk[]
    keys: TypingKey[]
    total: number
    offset: number
    error?: string
  }>
  onKey: (
    callback: (event: TypingKey & { dayKey: string }) => void,
  ) => () => void
  getResearch: () => Promise<{
    profile?: { id: string; full_name: string | null; email: string | null }
    sessions?: number
    events?: number
    error?: string
    active?: boolean
  }>
  updateProfile: (values: {
    full_name: string
    email: string
  }) => Promise<{ ok: boolean; error?: string }>
  exportResearch: (selection?: {
    mode: string
    start?: string
    end?: string
  }) => Promise<{
    counts?: { logs: number; revisions: number; traces: number }
    ok: boolean
    canceled?: boolean
    error?: string
    directory?: string
  }>
  setAppText: (enabled: boolean) => Promise<{ enabled: boolean; state: string }>
  requestCapturePermission: () => Promise<{ ok: boolean }>
  repairAccessibility: () => Promise<{ ok: boolean }>
  startTextCapture: () => Promise<{ tracking: boolean }>
  restartCapture: () => Promise<{ ok: boolean }>
  setTyping: (enabled: boolean) => Promise<{ enabled: boolean; state: string }>
  onTyped: (callback: (chunk: TextChunk) => void) => () => void
  platform: NodeJS.Platform
  isDesktop: boolean
  setTracking: (
    enabled: boolean,
  ) => Promise<{ ok: boolean; tracking: boolean; accessibility?: boolean }>
  getTracking: () => Promise<{
    researchIssue?: string
    tracking: boolean
    platform: string
    accessibility: boolean
    typingEnabled: boolean
    typingState: string
    appTextEnabled: boolean
    appTextState: string
    sessionStartedMs?: number | null
    storageIssue?: string
    clipboardUnavailable?: boolean
    typingApp?: string
    lastKeyAtMs?: number
  }>
  getSessionData: () => Promise<TraceSessionData>
  listLogDays: () => Promise<string[]>
  getLogDay: (dayKey: string) => Promise<LogDay | null>
  onDayChanged: (callback: (session: TraceSessionData) => void) => () => void
  saveSessionPartial: (partial: {
    dayKey?: string
    contentChunks?: TextChunk[]
    clipboardEvents?: ClipboardEvent[]
    activityEvents?: ActivityEvent[]
    sessionStartedMs?: number | null
    trackingOn?: boolean
  }) => Promise<{ ok: boolean }>
  clearSessionData: () => Promise<{ ok: boolean }>
  getClipboardHistory: () => Promise<ClipboardEvent[]>
  clearClipboardHistory: () => Promise<{ ok: boolean }>
  openAccessibilitySettings: () => Promise<{
    ok: boolean
    accessibility?: boolean
  }>
  refreshPermissions: () => Promise<{
    ok: boolean
    accessibility: boolean
    tracking: boolean
  }>
  readClipboardNow: () => Promise<{
    text: string
    formats: string[]
    hasImage: boolean
    imageDataUrl?: string
    imageSize?: { width: number; height: number }
    charCount: number
    wordCount: number
    lineCount: number
    appName: string
    title: string
    url?: string
  }>
  recordClipboardEvent: (payload: {
    action: 'copy' | 'paste'
    text?: string
    sourceTitle?: string
    targetTitle?: string
  }) => Promise<{ ok: boolean }>
  writeClipboardText: (text: string) => Promise<{ ok: boolean }>
  onActivity: (callback: (event: TraceActivityEvent) => void) => () => void
  onClipboard: (callback: (event: ClipboardEvent) => void) => () => void
  onStatus: (callback: (status: TraceStatus) => void) => () => void
}

declare global {
  interface Window {
    traceDesktop?: TraceDesktop
  }
}

export {}
