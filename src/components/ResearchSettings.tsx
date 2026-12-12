import { useEffect, useState } from 'react'

export function ResearchSettings({
  selectedDay,
  readOnly = false,
}: {
  selectedDay: string
  readOnly?: boolean
}) {
  const [data, setData] = useState<Awaited<
    ReturnType<NonNullable<Window['traceDesktop']>['getResearch']>
  > | null>(null)
  const [name, setName] = useState(''),
    [email, setEmail] = useState('')
  const [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false)
  const now = new Date()
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
  const [mode, setMode] = useState(selectedDay ? 'day' : 'all')
  const [start, setStart] = useState(selectedDay || today)
  const [end, setEnd] = useState(today)
  useEffect(() => {
    if (selectedDay) {
      setMode('day')
      setStart(selectedDay)
    }
  }, [selectedDay])
  useEffect(() => {
    let live = true
    window.traceDesktop
      ?.getResearch()
      .then((value) => {
        if (!live) return
        setData(value)
        setName(value.profile?.full_name || '')
        setEmail(value.profile?.email || '')
      })
      .catch(() => {
        if (live)
          setStatus(
            'Research settings could not load. Reopen Settings to try again.',
          )
      })
    const timer = setInterval(() => {
      window.traceDesktop
        ?.getResearch()
        .then((value) => {
          if (live) setData(value)
        })
        .catch(() => {})
    }, 3000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [])
  async function run(action: () => Promise<void>) {
    setBusy(true)
    setStatus('')
    try {
      await action()
    } catch {
      setStatus('The action failed. Your recorded data has been kept.')
    } finally {
      setBusy(false)
    }
  }
  if (!window.traceDesktop) return null
  return (
    <div className="typing-controls typing-controls--settings research-settings">
      <h3>Research records</h3>
      <p>
        Stored on this device.{' '}
        {data
          ? `${data.events ?? 0} events across ${data.sessions ?? 0} sessions.`
          : 'Loading…'}{' '}
        Nothing is uploaded.
      </p>
      <p>
        Export activity, copies, pastes and text. The revisions CSV compares the
        first and latest saved text.
      </p>
      {data?.error && (
        <p role="alert">Research recording needs attention: {data.error}</p>
      )}
      <form
        className="export-options"
        onSubmit={(event) => {
          event.preventDefault()
          void run(async () => {
            const result = await window.traceDesktop!.exportResearch({
              mode,
              start,
              end,
            })
            setStatus(
              result.ok
                ? `Exported ${result.counts?.logs ?? 0} log rows and ${result.counts?.revisions ?? 0} revisions in five CSV files to ${result.directory}.`
                : result.canceled
                  ? 'Export canceled.'
                  : result.error || 'Export failed.',
            )
          })
        }}
      >
        <label htmlFor="export-period">Export period</label>
        <select
          id="export-period"
          value={mode}
          onChange={(e) => {
            setMode(e.target.value)
            setStatus('')
          }}
        >
          <option value="all">All saved dates</option>
          <option value="fortnight">Last 14 days</option>
          <option value="day">One day</option>
          <option value="since">From a date through today</option>
          <option value="range">Custom date range</option>
        </select>
        {['day', 'since', 'range'].includes(mode) && (
          <>
            <label htmlFor="export-start">
              {mode === 'day' ? 'Date' : 'From'}
            </label>
            <input
              required
              id="export-start"
              type="date"
              value={start}
              max={today}
              onChange={(e) => setStart(e.target.value)}
            />
          </>
        )}
        {mode === 'range' && (
          <>
            <label htmlFor="export-end">Through</label>
            <input
              required
              id="export-end"
              type="date"
              value={end}
              min={start}
              max={today}
              onChange={(e) => setEnd(e.target.value)}
            />
          </>
        )}
        <button disabled={busy || !data || Boolean(data.error)}>
          Export research CSVs
        </button>
      </form>
      {!readOnly && (
        <details>
          <summary>Participant details (optional)</summary>
          <p>
            A local participant ID is assigned automatically. Leave identifying
            details blank if they are not needed.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void run(async () => {
                const result = await window.traceDesktop!.updateProfile({
                  full_name: name,
                  email,
                })
                setStatus(
                  result.ok
                    ? 'Participant details saved locally.'
                    : result.error || 'Could not save participant details.',
                )
              })
            }}
          >
            <label htmlFor="participant-name">Name</label>
            <input
              id="participant-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={2048}
            />
            <label htmlFor="participant-email">Email</label>
            <input
              id="participant-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              maxLength={2048}
            />
            <button disabled={busy || !data}>Save participant details</button>
          </form>
        </details>
      )}
      <p role="status">{busy ? 'Working…' : status}</p>
    </div>
  )
}
