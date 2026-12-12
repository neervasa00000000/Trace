import { useCallback, useEffect, useRef, useState } from 'react'
import {
  dedupeActivityEvents,
  type ActivityEvent,
  type ClipboardEvent,
  type ProvenanceLabel,
  type TextChunk,
} from '../data/types'
function formatNow() {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}
function countWords(text: string) {
  const t = text.trim()
  return t ? t.split(/\s+/).length : 0
}
function clipToChunk(clip: ClipboardEvent): TextChunk {
  const sourceLabel =
    clip.action === 'paste' && clip.targetApp
      ? `Copied in ${clip.sourceApp} → Pasted in ${clip.targetApp}`
      : clip.sourceTitle && clip.sourceTitle !== clip.sourceApp
        ? `${clip.sourceApp} · ${clip.sourceTitle}`
        : clip.sourceApp
  return {
    id: `chunk-${clip.id}`,
    captureMethod: 'clipboard',
    text: clip.text,
    originalText: clip.originalText ?? clip.text,
    editTracking: clip.editTracking,
    label: clip.provenance,
    startedAt: clip.at,
    atMs: clip.atMs,
    dwellSec: 0,
    charCount: clip.charCount,
    wordCount: clip.wordCount,
    sourceApp: clip.sourceApp,
    sourceTitle: clip.sourceTitle,
    sourceUrl: clip.sourceUrl,
    sourceHint: sourceLabel,
  }
}
export function useLiveActivity(
  trackingOn: boolean,
  setTrackingOn: (enabled: boolean) => void,
) {
  const [dayKey, setDayKey] = useState('')
  const [events, setEvents] = useState<ActivityEvent[]>([])
  const [clipboardEvents, setClipboardEvents] = useState<ClipboardEvent[]>([])
  const [contentChunks, setContentChunks] = useState<TextChunk[]>([])
  const [sessionStartedMs, setSessionStartedMs] = useState<number | null>(null)
  const [accessibilityOk, setAccessibilityOk] = useState(true)
  const [privacyLabel, setPrivacyLabel] = useState<string | null>(null)
  const [appTextEnabled, setAppTextEnabled] = useState(false)
  const [appTextState, setAppTextState] = useState('off')
  const [typingEnabled, setTypingEnabled] = useState(false)
  const [typingState, setTypingState] = useState('off')
  const [typingApp, setTypingApp] = useState('')
  const [typingError, setTypingError] = useState('')
  const [hydrated, setHydrated] = useState(false)
  const [storageIssue, setStorageIssue] = useState('')
  const [researchError, setResearchError] = useState('')
  const [clipboardUnavailable, setClipboardUnavailable] = useState(false)
  const [connectionError, setConnectionError] = useState(false)
  const desktop =
    typeof window !== 'undefined' ? window.traceDesktop : undefined
  const contentSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const persistContent = useCallback(
    (chunks: TextChunk[], startedMs: number | null) => {
      if (!desktop?.saveSessionPartial) return
      if (contentSaveTimer.current) clearTimeout(contentSaveTimer.current)
      contentSaveTimer.current = setTimeout(() => {
        void desktop.saveSessionPartial?.({
          dayKey,
          contentChunks: chunks.filter((chunk) => !chunk.captureMethod),
          sessionStartedMs: startedMs,
        })
      }, 400)
    },
    [desktop, dayKey],
  )
  useEffect(() => {
    if (!desktop?.getSessionData) {
      setHydrated(true)
      return
    }
    let cancelled = false
    let rolledOver = false
    const replaceDay = (
      data: Awaited<ReturnType<typeof desktop.getSessionData>>,
    ) => {
      setDayKey(data.dayKey)
      setEvents(data.activityEvents)
      setClipboardEvents(data.clipboardEvents)
      setContentChunks(data.contentChunks)
      setSessionStartedMs(data.sessionStartedMs)
      setTrackingOn(data.trackingOn)
      setHydrated(true)
    }
    const unsubscribe = desktop.onDayChanged((data) => {
      rolledOver = true
      if (contentSaveTimer.current) clearTimeout(contentSaveTimer.current)
      replaceDay(data)
    })
    void desktop
      .getSessionData()
      .then((data) => {
        if (cancelled || rolledOver) return
        setDayKey(data.dayKey)
        setTrackingOn(data.trackingOn)
        const mergeById = <
          T extends {
            id: string
          },
        >(
          live: T[],
          stored: T[],
        ) => {
          const ids = new Set(live.map((row) => row.id))
          return [...live, ...stored.filter((row) => !ids.has(row.id))]
        }
        setEvents((live) =>
          dedupeActivityEvents(mergeById(live, data.activityEvents)),
        )
        setClipboardEvents((live) => mergeById(live, data.clipboardEvents))
        const stored = data.contentChunks.length
          ? data.contentChunks
          : data.clipboardEvents.map(clipToChunk)
        setContentChunks((live) => mergeById(live, stored))
        setSessionStartedMs(data.sessionStartedMs)
        setHydrated(true)
      })
      .catch(() => {
        if (!cancelled) setConnectionError(true)
      })
    return () => {
      cancelled = true
      unsubscribe()
      if (contentSaveTimer.current) clearTimeout(contentSaveTimer.current)
    }
  }, [desktop, setTrackingOn])
  useEffect(() => {
    if (!hydrated) return
    if (!desktop && trackingOn)
      setSessionStartedMs((prev) => prev ?? Date.now())
  }, [trackingOn, desktop, hydrated])
  useEffect(() => {
    if (!desktop?.onActivity) return
    return desktop.onActivity((ev) => {
      setEvents((prev) => {
        const next: ActivityEvent = {
          id: ev.id,
          at: ev.at,
          kind: ev.kind,
          title: ev.title,
          detail: ev.detail,
          appName: ev.appName,
          url: ev.url,
          atMs: ev.atMs ?? Date.now(),
          dwellSec: ev.dwellSec ?? 0,
          active: ev.active,
        }
        const idx = prev.findIndex((p) => p.id === next.id)
        if (idx >= 0) {
          const copy = [...prev]
          copy[idx] = next
          return copy
        }
        return [next, ...prev]
      })
    })
  }, [desktop])
  useEffect(() => {
    if (!desktop) return
    void desktop
      .getTracking()
      .then((status) => {
        setAccessibilityOk(status.accessibility)
        if (status.sessionStartedMs !== undefined)
          setSessionStartedMs(status.sessionStartedMs)
        setTypingEnabled(status.typingEnabled)
        setTypingState(status.typingState)
        setTypingApp(status.typingApp || '')
        setAppTextEnabled(status.appTextEnabled)
        setAppTextState(status.appTextState)
        setStorageIssue(status.storageIssue ?? '')
        setResearchError(status.researchIssue || '')
        setClipboardUnavailable(status.clipboardUnavailable === true)
      })
      .catch(() => setConnectionError(true))
    return desktop.onTyped((chunk) => {
      setContentChunks((prev) => {
        const index =
          chunk.captureMethod === 'conversation'
            ? prev.findIndex((item) => item.id === chunk.id)
            : -1
        if (index < 0)
          return [chunk, ...prev.filter((item) => item.id !== chunk.id)]
        const next = [...prev]
        next[index] = chunk
        return next
      })
    })
  }, [desktop])
  const toggleAppText = useCallback(
    async (enabled: boolean) => {
      setTypingError('')
      try {
        const result = await desktop?.setAppText(enabled)
        if (result) {
          setAppTextEnabled(result.enabled)
          setAppTextState(result.state)
        }
      } catch {
        setTypingError(
          'Could not change app text capture. Restart Trace and try again.',
        )
      }
    },
    [desktop],
  )
  const toggleTyping = useCallback(
    async (enabled: boolean) => {
      setTypingError('')
      try {
        const result = await desktop?.setTyping(enabled)
        if (result) {
          setTypingEnabled(result.enabled)
          setTypingState(result.state)
        }
      } catch {
        setTypingError(
          'Could not change typing capture. Restart Trace and try again.',
        )
      }
    },
    [desktop],
  )
  const upsertClipAndChunk = useCallback((clip: ClipboardEvent) => {
    setClipboardEvents((prev) => {
      const idx = prev.findIndex((p) => p.id === clip.id)
      if (idx >= 0) {
        const copy = [...prev]
        copy[idx] = clip
        return copy
      }
      return [clip, ...prev]
    })
    setContentChunks((prev) => {
      const chunk = clipToChunk(clip)
      const idx = prev.findIndex((p) => p.id === chunk.id)
      let next: TextChunk[]
      if (idx >= 0) {
        const copy = [...prev]
        copy[idx] = chunk
        next = copy
      } else {
        next = [chunk, ...prev]
      }
      return next
    })
  }, [])
  useEffect(() => {
    if (!desktop?.onClipboard) return
    return desktop.onClipboard((clip) => {
      upsertClipAndChunk(clip)
    })
  }, [desktop, upsertClipAndChunk])
  useEffect(() => {
    if (!trackingOn) return
    const onWindowCopy = (e: globalThis.ClipboardEvent) => {
      if (desktop?.isDesktop) return
      const selected =
        window.getSelection()?.toString() ||
        e.clipboardData?.getData('text/plain') ||
        ''
      if (!selected.trim()) return
      const nowMs = Date.now()
      const at = formatNow()
      upsertClipAndChunk({
        id: `web-copy-${nowMs}`,
        action: 'copy',
        at,
        atMs: nowMs,
        text: selected,
        charCount: selected.length,
        wordCount: countWords(selected),
        lineCount: selected.split(/\r\n|\r|\n/).length,
        contentType: /^https?:\/\/\S+$/i.test(selected.trim()) ? 'url' : 'text',
        provenance: 'paste',
        sourceApp: 'Trace',
        sourceTitle: document.title || 'Trace Session',
        sourceKind: 'app',
        formats: ['text/plain'],
      })
    }
    const onWindowPaste = (e: globalThis.ClipboardEvent) => {
      const pasted = e.clipboardData?.getData('text/plain') || ''
      if (desktop?.recordClipboardEvent) {
        void desktop.recordClipboardEvent({
          action: 'paste',
          text: pasted,
          targetTitle: 'Trace',
        })
        return
      }
      if (!pasted.trim()) return
      const nowMs = Date.now()
      const at = formatNow()
      upsertClipAndChunk({
        id: `web-paste-${nowMs}`,
        action: 'paste',
        at,
        atMs: nowMs,
        text: pasted,
        charCount: pasted.length,
        wordCount: countWords(pasted),
        lineCount: pasted.split(/\r\n|\r|\n/).length,
        contentType: /^https?:\/\/\S+$/i.test(pasted.trim()) ? 'url' : 'text',
        provenance: 'paste',
        sourceApp: 'Clipboard',
        sourceTitle: 'Clipboard',
        sourceKind: 'app',
        targetApp: 'Trace',
        targetTitle: 'Trace',
        targetKind: 'app',
        formats: ['text/plain'],
      })
    }
    window.addEventListener('copy', onWindowCopy)
    window.addEventListener('paste', onWindowPaste)
    return () => {
      window.removeEventListener('copy', onWindowCopy)
      window.removeEventListener('paste', onWindowPaste)
    }
  }, [trackingOn, desktop, upsertClipAndChunk])
  useEffect(() => {
    if (!desktop?.onStatus) return
    return desktop.onStatus((status) => {
      setAccessibilityOk(status.accessibility)
      if (status.sessionStartedMs !== undefined)
        setSessionStartedMs(status.sessionStartedMs)
      setStorageIssue(status.storageIssue ?? '')
      setResearchError(status.researchIssue || '')
      setClipboardUnavailable(status.clipboardUnavailable === true)
      if (typeof status.appTextEnabled === 'boolean')
        setAppTextEnabled(status.appTextEnabled)
      if (status.appTextState) setAppTextState(status.appTextState)
      if (typeof status.typingEnabled === 'boolean')
        setTypingEnabled(status.typingEnabled)
      if (status.typingState) setTypingState(status.typingState)
      if (status.typingApp !== undefined) setTypingApp(status.typingApp)
      if (status.reason === 'privacy' && status.privacyLabel) {
        setPrivacyLabel(status.privacyLabel)
      } else if (status.reason !== 'privacy') {
        setPrivacyLabel(null)
      }
    })
  }, [desktop])
  useEffect(() => {
    if (!desktop?.refreshPermissions) return
    const onFocus = () => {
      void desktop
        .refreshPermissions?.()
        .then((s) => {
          setAccessibilityOk(s.accessibility)
        })
        .catch(() => setConnectionError(true))
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [desktop])
  useEffect(() => {
    if (!hydrated || !contentChunks.some((chunk) => !chunk.captureMethod))
      return
    persistContent(contentChunks, sessionStartedMs)
  }, [contentChunks, sessionStartedMs, hydrated, persistContent])
  const addOwnChunk = useCallback(
    (
      text: string,
      label: ProvenanceLabel = 'own',
      sourceHint = 'Typed in Trace',
    ) => {
      const trimmed = text.trim()
      if (!trimmed) return
      const nowMs = Date.now()
      const chunk: TextChunk = {
        id: `own-${nowMs}`,
        text: trimmed,
        originalText: trimmed,
        label,
        startedAt: formatNow(),
        atMs: nowMs,
        dwellSec: 0,
        charCount: trimmed.length,
        wordCount: countWords(trimmed),
        sourceApp: 'Trace',
        sourceTitle: 'Content',
        sourceHint,
      }
      setContentChunks((prev) => [chunk, ...prev])
    },
    [],
  )
  const updateChunkText = useCallback((id: string, nextText: string) => {
    setContentChunks((prev) =>
      prev.map((chunk) => {
        if (chunk.id !== id) return chunk
        const wasPasted =
          chunk.label === 'paste' ||
          chunk.label === 'ai' ||
          chunk.label === 'modified_after_paste'
        const isModified =
          wasPasted &&
          chunk.originalText !== undefined &&
          nextText.trim() !== chunk.originalText.trim()
        return {
          ...chunk,
          text: nextText,
          charCount: nextText.length,
          wordCount: countWords(nextText),
          label: isModified ? 'modified_after_paste' : chunk.label,
        }
      }),
    )
  }, [])
  const updateChunkLabel = useCallback((id: string, label: ProvenanceLabel) => {
    setContentChunks((prev) =>
      prev.map((c) => (c.id === id ? { ...c, label } : c)),
    )
  }, [])
  const clearClipboardEvents = useCallback(() => {
    setClipboardEvents([])
    void desktop?.clearClipboardHistory?.()
  }, [desktop])
  return {
    researchError,
    storageIssue,
    clipboardUnavailable,
    connectionError,
    dayKey,
    events,
    clipboardEvents,
    contentChunks,
    sessionStartedMs,
    hydrated,
    isDesktop: Boolean(desktop?.isDesktop),
    accessibilityOk,
    privacyLabel,
    typingEnabled,
    typingState,
    typingApp,
    appTextEnabled,
    appTextState,
    toggleAppText,
    requestCapturePermission: () => desktop?.requestCapturePermission(),
    typingError,
    toggleTyping,
    openAccessibilitySettings: () => desktop?.openAccessibilitySettings?.(),
    refreshPermissions: () => desktop?.refreshPermissions?.(),
    writeClipboardText: (text: string) => desktop?.writeClipboardText?.(text),
    addOwnChunk,
    updateChunkText,
    updateChunkLabel,
    clearClipboardEvents,
  }
}
