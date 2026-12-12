import { useEffect, useState } from 'react'
import type { TypingKey } from '../data/types'
import { keyLabel } from '../data/typingKeys.mjs'

export function KeyHistory({
  dayKey,
  draftId,
  count,
}: {
  dayKey: string
  draftId: string
  count?: number
}) {
  const [open, setOpen] = useState(false)
  const [offset, setOffset] = useState(0)
  const [query, setQuery] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [data, setData] = useState<{
    keys: TypingKey[]
    total: number
    error?: string
  } | null>(null)
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setData(null)
    const desktop = window.traceDesktop
    if (!desktop) {
      setData({
        keys: [],
        total: 0,
        error: 'Open the desktop app to view saved keys.',
      })
      return
    }
    const timer = setTimeout(
      () =>
        void desktop
          .getTypingHistory({ dayKey, draftId, offset, keyQuery: query })
          .then((result) => {
            if (!cancelled) setData(result)
          })
          .catch(() => {
            if (!cancelled)
              setData({
                keys: [],
                total: 0,
                error: 'Could not load keys. Try Refresh.',
              })
          }),
      query ? 150 : 0,
    )
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [open, dayKey, draftId, offset, attempt, query])
  const total = query.trim()
    ? data?.total || 0
    : Math.max(data?.total || 0, count || 0)
  return (
    <details
      className="key-history"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Keystrokes{count !== undefined ? ` (${count})` : ''}</summary>
      {open && (
        <div>
          <label className="key-search">
            Filter keys
            <input
              type="search"
              maxLength={256}
              value={query}
              placeholder="For example: Backspace or ⌘c"
              onChange={(event) => {
                setQuery(event.target.value)
                setOffset(0)
              }}
            />
          </label>
          {!data ? (
            <p role="status">Loading keys…</p>
          ) : data.error ? (
            <p role="alert">{data.error}</p>
          ) : (
            <>
              {data.keys.length ? (
                <ol start={offset + 1} className="key-events">
                  {data.keys.map((key) => (
                    <li key={key.id}>
                      <time>
                        {new Date(key.atMs).toLocaleTimeString([], {
                          hour12: false,
                        })}
                      </time>
                      <kbd>{keyLabel(key)}</kbd>
                    </li>
                  ))}
                </ol>
              ) : (
                <p>
                  {query
                    ? 'No matching keys.'
                    : 'No individual key history is available for this recording.'}
                </p>
              )}
              <p>
                {data.keys.length
                  ? `${offset + 1}–${offset + data.keys.length} of ${total} keys`
                  : ''}
              </p>
            </>
          )}
          <div className="key-history-actions">
            <button
              type="button"
              disabled={!data || offset === 0}
              onClick={() => setOffset((value) => Math.max(0, value - 100))}
            >
              Previous keys
            </button>
            <button
              type="button"
              disabled={!data || offset + 100 >= total}
              onClick={() => setOffset((value) => value + 100)}
            >
              Next keys
            </button>
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Refresh keys
            </button>
          </div>
        </div>
      )}
    </details>
  )
}
