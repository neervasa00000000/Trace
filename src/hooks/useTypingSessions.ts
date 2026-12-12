import { useEffect, useState } from 'react'
import type { TextChunk, TypingKey } from '../data/types'
import { appendKeySession } from '../data/typingKeys.mjs'
export function useTypingSessions(dayKey: string) {
  const [result, setResult] = useState<{
    dayKey: string
    sessions: TextChunk[]
    error: string
    loading: boolean
  }>({ dayKey, sessions: [], error: '', loading: true })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const desktop = window.traceDesktop
    if (!desktop || !dayKey) {
      setResult({ dayKey, sessions: [], error: '', loading: false })
      return
    }
    let cancelled = false
    let hydrated = false
    const queued: TypingKey[] = []
    setResult({ dayKey, sessions: [], error: '', loading: true })
    const unsubscribe = desktop.onKey((event) => {
      if (event.dayKey !== dayKey || cancelled) return
      if (!hydrated) queued.push(event)
      else
        setResult((previous) => ({
          ...previous,
          sessions: appendKeySession(previous.sessions, event),
        }))
    })
    void desktop
      .getTypingHistory({ dayKey })
      .then((data) => {
        if (cancelled) return
        let sessions = data.sessions
        for (const event of queued) sessions = appendKeySession(sessions, event)
        hydrated = true
        setResult({ dayKey, sessions, error: data.error || '', loading: false })
      })
      .catch(() => {
        if (!cancelled) {
          hydrated = true
          setResult({
            dayKey,
            sessions: queued.reduce<TextChunk[]>(
              (rows, event) => appendKeySession(rows, event),
              [],
            ),
            error: 'Could not load saved keystrokes. Retry to open this day.',
            loading: false,
          })
        }
      })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [dayKey, attempt])
  return {
    sessions: result.dayKey === dayKey ? result.sessions : [],
    error: result.dayKey === dayKey ? result.error : '',
    loading: result.dayKey !== dayKey || result.loading,
    retry: () => setAttempt((value) => value + 1),
  }
}
