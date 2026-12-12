import {
  buildAppBreakdown,
  formatDurationSec,
  type ActivityEvent,
} from '../data/types'
type Props = {
  events: ActivityEvent[]
  selectedApp?: string | null
  onSelectApp?: (appName: string | null) => void
}
export function ActivityChart({
  events,
  selectedApp = null,
  onSelectApp,
}: Props) {
  const breakdown = buildAppBreakdown(events)
  if (events.length === 0) return null
  const size = 148
  const stroke = 22
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  let cumulativeFraction = 0
  return (
    <div className="panel activity-chart-panel">
      <div className="activity-chart-top">
        <div>
          <h3>Focus vs Hopping Breakdown</h3>
          <p className="activity-chart-sub">
            {breakdown.patternLabel} ·{' '}
            {selectedApp
              ? `Filtered by ${selectedApp} (click slice to reset)`
              : onSelectApp
                ? 'Click an app slice or row to filter activity'
                : 'Live app share & session rhythm'}
          </p>
        </div>

        <span
          className={`pattern-pill pattern-pill--${breakdown.patternLabel === 'Singular focus' ? 'focus' : 'hop'}`}
        >
          {breakdown.patternLabel}
        </span>
      </div>

      <div className="activity-chart-grid">
        <div className="pie-wrap">
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            className="pie-svg"
            role="img"
            aria-label="App time share chart"
          >
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="#eef1f5"
              strokeWidth={stroke}
            />
            {breakdown.items.map((item) => {
              const fraction =
                breakdown.totalDwellSec > 0
                  ? item.dwellSec / breakdown.totalDwellSec
                  : 0
              const dash = Math.max(0, fraction * circumference)
              const offset = -cumulativeFraction * circumference
              cumulativeFraction += fraction
              const isSelected = selectedApp === item.appName
              const isDimmed = Boolean(selectedApp && !isSelected)
              return (
                <circle
                  key={item.appName}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={isSelected ? stroke + 4 : stroke}
                  strokeDasharray={`${dash} ${circumference}`}
                  strokeDashoffset={offset}
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                  style={{
                    opacity: isDimmed ? 0.32 : 1,
                    cursor: onSelectApp ? 'pointer' : 'default',
                    transition:
                      'stroke-dasharray 0.25s ease, opacity 0.2s ease',
                  }}
                  onClick={() => {
                    if (!onSelectApp) return
                    onSelectApp(isSelected ? null : item.appName)
                  }}
                >
                  <title>
                    {item.appName}: {formatDurationSec(item.dwellSec)} (
                    {item.pct}%)
                  </title>
                </circle>
              )
            })}
          </svg>
          <div className="pie-center">
            <strong className="mono">{breakdown.items.length}</strong>
            <span>{breakdown.items.length === 1 ? 'app' : 'apps'}</span>
          </div>
        </div>

        <div className="activity-chart-details">
          <div className="hop-bar-block">
            <div className="hop-bar-labels">
              <span>
                <strong>Singular Focus</strong> (≥15s stays) ·{' '}
                <span className="mono">
                  {formatDurationSec(breakdown.focusedSec)} (
                  {breakdown.focusedPct}%)
                </span>
              </span>
              <span>
                <strong>Hopping</strong> (&lt;15s switches) ·{' '}
                <span className="mono">
                  {formatDurationSec(breakdown.hoppingSec)} (
                  {breakdown.hoppingPct}%)
                </span>
              </span>
            </div>
            <div className="hop-bar-track">
              <div
                className="hop-bar-fill hop-bar-fill--focus"
                style={{ width: `${breakdown.focusedPct}%` }}
              />
              <div
                className="hop-bar-fill hop-bar-fill--hop"
                style={{ width: `${breakdown.hoppingPct}%` }}
              />
            </div>
          </div>

          <ul className="pie-legend">
            {breakdown.items.slice(0, 6).map((item) => {
              const isSelected = selectedApp === item.appName
              return (
                <li key={item.appName}>
                  <button
                    type="button"
                    className="pie-legend-btn"
                    data-selected={isSelected ? 'true' : undefined}
                    onClick={() => {
                      if (!onSelectApp) return
                      onSelectApp(isSelected ? null : item.appName)
                    }}
                  >
                    <span
                      className="pie-dot"
                      style={{ background: item.color }}
                      aria-hidden
                    />
                    <span className="pie-app-name">{item.appName}</span>
                    <span className="pie-visits mono">
                      {item.visits} {item.visits === 1 ? 'stay' : 'stays'}
                    </span>
                    <span className="pie-dwell mono">
                      {formatDurationSec(item.dwellSec)} · {item.pct}%
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </div>
  )
}
