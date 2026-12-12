import { LogList } from './LogList'
import { useMemo, useState } from 'react'
import {
  dedupeActivityEvents,
  formatDurationSec,
  normalizeTitle,
  type ActivityEvent,
} from '../data/types'
type Props = {
  events: ActivityEvent[]
  trackingOn: boolean
  initialApp?: string | null
  archived?: boolean
}
export function ActivityTab({
  events,
  trackingOn,
  archived = false,
  initialApp = null,
}: Props) {
  const [selectedApp, setSelectedApp] = useState<string | null>(initialApp)
  const cleaned = useMemo(() => dedupeActivityEvents(events), [events])
  const prevByEventId = useMemo(() => {
    const map = new Map<
      string,
      {
        fromApp: string
        fromTitle: string
      }
    >()
    for (let i = 0; i < cleaned.length - 1; i++) {
      const curr = cleaned[i]
      const older = cleaned[i + 1]
      map.set(curr.id, {
        fromApp: older.appName || older.title,
        fromTitle: normalizeTitle(older.title) || older.title,
      })
    }
    return map
  }, [cleaned])
  const visibleEvents = selectedApp
    ? cleaned.filter((ev) => (ev.appName || ev.title) === selectedApp)
    : cleaned
  return (
    <section className="pane-section" aria-labelledby="activity-heading">
      <header className="pane-head">
        <div>
          <h2 id="activity-heading">Activity</h2>
          <p className="pane-sub">
            {archived ? 'Saved day' : trackingOn ? 'Recording' : 'Stopped'}
          </p>
        </div>
        {selectedApp && (
          <button
            type="button"
            className="clip-clear-btn"
            onClick={() => setSelectedApp(null)}
          >
            Show all apps
          </button>
        )}
      </header>

      {cleaned.length === 0 ? (
        <div className="empty-hint">
          {archived
            ? 'No activity saved for this day'
            : trackingOn
              ? 'Switch apps or tabs to capture'
              : 'Turn Tracking On'}
        </div>
      ) : (
        <LogList
          key={selectedApp ?? ''}
          className="activity-list"
          label="Activity entries"
          rows={visibleEvents}
          renderRow={(ev) => {
            const appName = ev.appName || ev.title
            const prev = prevByEventId.get(ev.id)
            const currTitle = normalizeTitle(ev.title) || ev.title
            const showAppJump = Boolean(prev && prev.fromApp !== appName)
            const showTabJump = Boolean(
              prev &&
              prev.fromApp === appName &&
              prev.fromTitle &&
              currTitle &&
              prev.fromTitle !== currTitle,
            )
            return (
              <li key={ev.id} data-active={ev.active ? 'true' : undefined}>
                <span className="mono time">{ev.at}</span>
                <span className={`kind kind--${ev.kind}`}>{ev.kind}</span>
                <div className="activity-copy">
                  {(showAppJump || showTabJump) && (
                    <span className="activity-transition">
                      {showAppJump ? (
                        <>
                          {prev?.fromApp}
                          <span className="arrow" aria-hidden>
                            →
                          </span>
                          <strong>{appName}</strong>
                        </>
                      ) : (
                        <>
                          {prev?.fromTitle}
                          <span className="arrow" aria-hidden>
                            →
                          </span>
                          <strong>{currTitle}</strong>
                        </>
                      )}
                    </span>
                  )}
                  <button
                    type="button"
                    className="text-link activity-filter-link"
                    aria-label={`Filter activity by ${appName}`}
                    aria-pressed={selectedApp === appName}
                    onClick={() =>
                      setSelectedApp((previous) =>
                        previous === appName ? null : appName,
                      )
                    }
                  >
                    {currTitle}
                  </button>
                  {ev.detail !== currTitle && <span>{ev.detail}</span>}
                </div>
                <span className="mono dwell">
                  {formatDurationSec(ev.dwellSec ?? 0)}
                  {ev.active && !archived ? ' · now' : ''}
                </span>
              </li>
            )
          }}
        />
      )}
    </section>
  )
}
