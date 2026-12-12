export type ProvenanceLabel =
  | 'observed'
  | 'own'
  | 'ai'
  | 'ai_reply'
  | 'user_message'
  | 'paste'
  | 'modified_after_paste'
export type TabId = 'overview' | 'content' | 'activity' | 'settings'
export type ClipboardContentType = 'text' | 'url' | 'code' | 'image'
export interface ClipboardEvent {
  id: string
  originalText?: string
  originalProvenance?: ProvenanceLabel
  editedAtMs?: number
  editTracking?: 'active' | 'unavailable'
  nativePasteId?: string
  action: 'copy' | 'paste'
  at: string
  atMs: number
  text: string
  charCount: number
  wordCount: number
  lineCount: number
  contentType: ClipboardContentType
  provenance: ProvenanceLabel
  sourceApp: string
  sourceTitle: string
  sourceUrl?: string
  sourceKind?: 'browser' | 'app' | 'file'
  sourceCopyId?: string
  targetApp?: string
  targetTitle?: string
  targetUrl?: string
  targetKind?: 'browser' | 'app' | 'file'
  formats: string[]
  imageDataUrl?: string
  imageSize?: {
    width: number
    height: number
  }
}
export interface TextChunk {
  keyboardText?: string
  keyboardSearchText?: string
  captureMode?: 'field' | 'keyboard'
  transcriptTruncated?: boolean
  lastKeyAtMs?: number
  researchSessionId?: string
  lastSequence?: number
  typingSessionId?: string
  keyCount?: number
  preserveOnClear?: boolean
  editTracking?: 'active' | 'unavailable'
  captureMethod?: 'typing' | 'clipboard' | 'app_text' | 'conversation'
  conversationProvider?: string
  id: string
  text: string
  baseText?: string
  originalText?: string
  label: ProvenanceLabel
  startedAt: string
  atMs?: number
  dwellSec: number
  charCount?: number
  wordCount?: number
  sourceApp?: string
  sourceTitle?: string
  sourceUrl?: string
  sourceHint?: string
}
export interface TypingKey {
  id: string
  draftId: string
  fieldId: string
  atMs: number
  keyCode: number
  key: string
  modifiers: string[]
  repeat: boolean
  appName: string
  windowTitle: string
  sessionId: string
  sequence: number
}
export interface LogDay {
  dayKey: string
  sessionStartedMs: number | null
  activityEvents: ActivityEvent[]
  clipboardEvents: ClipboardEvent[]
  contentChunks: TextChunk[]
}
export interface JumpEvent {
  id: string
  from: string
  to: string
  at: string
  gapSec: number
}
export interface ActivityEvent {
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
export interface AppBreakdownItem {
  appName: string
  kind: 'browser' | 'app' | 'file'
  dwellSec: number
  pct: number
  visits: number
  color: string
}
export const CHART_PALETTE = [
  '#0f766e',
  '#3558a0',
  '#b45309',
  '#7c3aed',
  '#be123c',
  '#0369a1',
  '#4d7c0f',
  '#64748b',
]
export const LABEL_META: Record<
  ProvenanceLabel,
  {
    name: string
    short: string
    tone: string
  }
> = {
  observed: {
    name: 'Observed app text (authorship unknown)',
    short: 'OBSERVED',
    tone: 'observed',
  },
  own: { name: 'Written by you', short: 'OWN', tone: 'own' },
  ai: { name: 'AI written', short: 'AI', tone: 'ai' },
  ai_reply: {
    name: 'AI reply in a conversation',
    short: 'AI REPLY',
    tone: 'ai',
  },
  user_message: {
    name: 'Your message in a conversation',
    short: 'TYPED',
    tone: 'own',
  },
  paste: { name: 'Copy-pasted', short: 'PASTE', tone: 'paste' },
  modified_after_paste: {
    name: 'Modified after paste',
    short: 'EDITED',
    tone: 'edited',
  },
}
export function formatDuration(totalMin: number): string {
  const safe = Math.max(0, Math.round(totalMin))
  const h = Math.floor(safe / 60)
  const m = safe % 60
  if (h === 0) return `${m}m`
  return `${h}h ${m}m`
}
export function formatDurationSec(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  const rem = s % 60
  if (m < 60) return rem ? `${m}m ${rem}s` : `${m}m`
  const h = Math.floor(m / 60)
  const rm = m % 60
  return rm ? `${h}h ${rm}m` : `${h}h`
}
export function normalizeTitle(title = ''): string {
  let t = String(title || '').trim()
  if (!t) return ''
  t = t.replace(/^\(\d{1,4}\)\s*/g, '')
  t = t.replace(/^\[\d{1,4}\]\s*/g, '')
  t = t.replace(/^•+\s*\d{0,4}\s*/g, '')
  t = t.replace(/\s*\(\d{1,4}\)\s*$/g, '')
  t = t.replace(/\s*\[\d{1,4}\]\s*$/g, '')
  t = t.replace(/\s*[-–—]\s*\d{1,4}\s*(new|unread|messages?)?\s*$/i, '')
  return t.replace(/\s+/g, ' ').trim()
}
function eventFocusKey(ev: ActivityEvent): string {
  const app = ev.appName || ev.title || ''
  if (ev.url) {
    return `${app}|url:${ev.url.replace(/#.*$/, '').replace(/\/$/, '')}`
  }
  return `${app}|title:${normalizeTitle(ev.title || '')}`
}
const NOISE_APP_NAMES = new Set([
  'UserNotificationCenter',
  'Notification Center',
  'Control Center',
  'Spotlight',
  'loginwindow',
  'Dock',
  'SystemUIServer',
])
export function isNoiseActivity(ev: ActivityEvent): boolean {
  const name = ev.appName || ev.title || ''
  const title = ev.title || ''
  const url = ev.url || ''
  if (NOISE_APP_NAMES.has(name)) return true
  const lower = `${name} ${title} ${url}`.toLowerCase()
  if (lower.includes('notification') || lower.includes('control center')) {
    return true
  }
  if (lower.includes('whatsapp')) return true
  return false
}
export function dedupeActivityEvents(events: ActivityEvent[]): ActivityEvent[] {
  const cleaned = events.filter((ev) => !isNoiseActivity(ev))
  const result: ActivityEvent[] = []
  for (const ev of cleaned) {
    const last = result[result.length - 1]
    if (last && eventFocusKey(last) === eventFocusKey(ev)) {
      const mergedDwell =
        last.id === ev.id
          ? Math.max(last.dwellSec ?? 0, ev.dwellSec ?? 0)
          : (last.dwellSec ?? 0) + (ev.dwellSec ?? 0)
      result[result.length - 1] = {
        ...last,
        dwellSec: mergedDwell,
        active: Boolean(last.active || ev.active),
        title: normalizeTitle(ev.title) || last.title,
      }
      continue
    }
    result.push({
      ...ev,
      title: normalizeTitle(ev.title) || ev.title,
    })
  }
  return result
}
export function buildJumps(events: ActivityEvent[]): JumpEvent[] {
  const chronological = dedupeActivityEvents([...events].reverse())
  const jumps: JumpEvent[] = []
  for (let i = 1; i < chronological.length; i++) {
    const prev = chronological[i - 1]
    const curr = chronological[i]
    const prevKey = eventFocusKey(prev)
    const currKey = eventFocusKey(curr)
    if (prevKey === currKey) continue
    const prevApp = prev.appName || prev.title
    const currApp = curr.appName || curr.title
    const prevTitle = normalizeTitle(prev.title) || prev.title
    const currTitle = normalizeTitle(curr.title) || curr.title
    let from = prevApp
    let to = currApp
    if (
      prevApp === currApp &&
      prevTitle &&
      currTitle &&
      prevTitle !== currTitle
    ) {
      from = `${prevApp} · ${prevTitle}`
      to = `${currApp} · ${currTitle}`
    }
    const gapSec =
      prev.atMs && curr.atMs
        ? Math.max(0, Math.round((curr.atMs - prev.atMs) / 1000))
        : 0
    jumps.push({
      id: `jump-${curr.id}`,
      from,
      to,
      at: curr.at,
      gapSec,
    })
  }
  return [...jumps].reverse()
}
export function buildAppBreakdown(events: ActivityEvent[]) {
  const byApp = new Map<
    string,
    {
      appName: string
      kind: 'browser' | 'app' | 'file'
      dwellSec: number
      visits: number
    }
  >()
  let focusedSec = 0
  let hoppingSec = 0
  let focusedCount = 0
  let hoppingCount = 0
  for (const ev of dedupeActivityEvents(events)) {
    const name = ev.appName || ev.title || 'Unknown'
    const sec = Math.max(0, ev.dwellSec ?? 0)
    const prev = byApp.get(name)
    if (prev) {
      prev.dwellSec += sec
      prev.visits += 1
    } else {
      byApp.set(name, {
        appName: name,
        kind: ev.kind,
        dwellSec: sec,
        visits: 1,
      })
    }
    if (sec >= 15) {
      focusedSec += sec
      focusedCount += 1
    } else {
      hoppingSec += sec
      hoppingCount += 1
    }
  }
  const totalDwellSec = Array.from(byApp.values()).reduce(
    (sum, item) => sum + item.dwellSec,
    0,
  )
  const items: AppBreakdownItem[] = Array.from(byApp.values())
    .sort((a, b) => b.dwellSec - a.dwellSec)
    .map((item, idx) => ({
      ...item,
      pct:
        totalDwellSec > 0
          ? Math.round((item.dwellSec / totalDwellSec) * 100)
          : 0,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
    }))
  const totalFocusVsHopSec = focusedSec + hoppingSec
  const focusedPct =
    totalFocusVsHopSec > 0
      ? Math.round((focusedSec / totalFocusVsHopSec) * 100)
      : 0
  const hoppingPct = totalFocusVsHopSec > 0 ? 100 - focusedPct : 0
  const topApp = items[0]
  const isSingularFocus =
    items.length === 1 || (topApp && topApp.pct >= 65 && focusedPct >= 50)
  return {
    items,
    totalDwellSec,
    focusedSec,
    hoppingSec,
    focusedCount,
    hoppingCount,
    focusedPct,
    hoppingPct,
    patternLabel: isSingularFocus ? 'Singular focus' : 'App hopping',
  }
}
export function summarizeActivity(
  events: ActivityEvent[],
  sessionStartedMs: number | null,
  endMs = Date.now(),
) {
  const cleaned = dedupeActivityEvents(events)
  const elapsedSec = sessionStartedMs
    ? Math.max(0, Math.round((endMs - sessionStartedMs) / 1000))
    : 0
  const jumps = buildJumps(cleaned)
  const browsers = cleaned.filter((e) => e.kind === 'browser').length
  const uniqueApps = new Set(cleaned.map((e) => e.appName || e.title)).size
  const breakdown = buildAppBreakdown(cleaned)
  const chronological = [...cleaned].sort(
    (a, b) => (a.atMs ?? 0) - (b.atMs ?? 0),
  )
  const appSwitchCount = chronological.reduce((count, event, index) => {
    if (!index) return count
    const previous = chronological[index - 1]
    return (
      count +
      Number(
        (previous.appName || previous.title) !== (event.appName || event.title),
      )
    )
  }, 0)
  return {
    elapsedSec,
    appSwitchCount,
    jumpCount: jumps.length,
    browsers,
    uniqueApps,
    jumps,
    breakdown,
  }
}
export function summarizeClipboard(clips: ClipboardEvent[]) {
  const copyCount = clips.filter((c) => c.action === 'copy').length
  const pasteCount = clips.filter((c) => c.action === 'paste').length
  const aiCount = clips.filter((c) => c.provenance === 'ai').length
  const totalWords = clips.reduce((acc, c) => acc + (c.wordCount || 0), 0)
  const totalChars = clips.reduce((acc, c) => acc + (c.charCount || 0), 0)
  const uniqueSources = new Set(clips.map((c) => c.sourceApp).filter(Boolean))
    .size
  return {
    total: clips.length,
    copyCount,
    pasteCount,
    aiCount,
    totalWords,
    totalChars,
    uniqueSources,
  }
}
