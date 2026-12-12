import {
  formatDurationSec,
  summarizeActivity,
  type ActivityEvent,
} from '../data/types'
import { ActivityChart } from './ActivityChart'
import { LogList } from './LogList'
type Props = {
  events: ActivityEvent[]
  sessionStartedMs: number | null
  trackingOn: boolean
  archived?: boolean
}
export function OverviewTab({
  events,
  sessionStartedMs,
  trackingOn,
  archived = false,
}: Props) {
  const endMs = archived
    ? events.reduce(
        (last, event) =>
          Math.max(last, (event.atMs ?? 0) + (event.dwellSec ?? 0) * 1000),
        sessionStartedMs ?? 0,
      )
    : undefined
  const stats = summarizeActivity(events, sessionStartedMs, endMs)
  return (
    <section className="pane-section" aria-labelledby="overview-heading">
      <header className="pane-head">
        <div>
          <h2 id="overview-heading">Overview</h2>
          <p className="pane-sub">
            {archived ? 'Saved day' : trackingOn ? 'Live session' : 'Paused'}
          </p>
        </div>
      </header>

      {events.length === 0 ? (
        <div className="empty-hint">No data yet</div>
      ) : (
        <>
          <div className="metric-grid">
            <article className="metric">
              <span className="metric-value">
                {formatDurationSec(stats.breakdown.totalDwellSec)}
              </span>
              <span className="metric-label">Recorded time</span>
            </article>
            <article className="metric">
              <span className="metric-value">{stats.appSwitchCount}</span>
              <span className="metric-label">App switches</span>
            </article>
            <article className="metric">
              <span className="metric-value">{stats.uniqueApps}</span>
              <span className="metric-label">Unique apps</span>
            </article>
            <article className="metric">
              <span className="metric-value">{stats.browsers}</span>
              <span className="metric-label">Browser events</span>
            </article>
          </div>

          <ActivityChart events={events} />

          <div className="panel">
            <h3>App and window changes</h3>
            {stats.jumps.length === 0 ? (
              <div className="empty-hint">No jumps yet</div>
            ) : (
              <LogList
                className="jump-list"
                rows={stats.jumps}
                renderRow={(j) => (
                  <li key={j.id}>
                    <span className="mono time">{j.at}</span>
                    <span className="path">
                      <strong>{j.from}</strong>
                      <span className="arrow" aria-hidden>
                        →
                      </span>
                      {j.to}
                    </span>
                    <span className="gap mono">{j.gapSec}s</span>
                  </li>
                )}
              />
            )}
          </div>
        </>
      )}
    </section>
  )
}
