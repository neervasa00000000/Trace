import { useEffect, useMemo, useState } from 'react'
import { ActivityTab } from './components/ActivityTab'
import { ContentTab } from './components/ContentTab'
import { OverviewTab } from './components/OverviewTab'
import { SettingsTab } from './components/SettingsTab'
import { dedupeActivityEvents, type LogDay, type TabId } from './data/types'
import { useLiveActivity } from './hooks/useLiveActivity'
const TABS: {
  id: TabId
  name: string
  hint: string
}[] = [
  { id: 'overview', name: 'Overview', hint: 'Time & jumps' },
  { id: 'content', name: 'My typing', hint: 'Text & keystrokes' },
  { id: 'activity', name: 'Activity', hint: 'Apps & browsers' },
  { id: 'settings', name: 'Settings', hint: 'Capture options' },
]
const isDesktop =
  typeof window !== 'undefined' && Boolean(window.traceDesktop?.isDesktop)
function sessionIdFrom(ms: number | null) {
  if (!ms) return 'Session'
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}
function formatLogDay(day: string) {
  return new Date(day + 'T12:00:00').toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
export default function App() {
  const [tab, setTab] = useState<TabId>('content')
  const [trackingOn, setTrackingOn] = useState(false)
  const live = useLiveActivity(trackingOn, setTrackingOn)
  const [selectedDay, setSelectedDay] = useState('')
  const [savedDays, setSavedDays] = useState<string[]>([])
  const availableDays = useMemo(
    () => [...new Set([live.dayKey, ...savedDays])].filter(Boolean).sort(),
    [live.dayKey, savedDays],
  )
  const selectedDate = selectedDay || live.dayKey
  const dayIndex = availableDays.indexOf(selectedDate)
  const [actionPending, setActionPending] = useState(false)
  const [actionError, setActionError] = useState('')
  const [archiveResult, setArchiveResult] = useState<{
    day: string
    log: LogDay | null
  } | null>(null)
  const desktop =
    typeof window !== 'undefined' ? window.traceDesktop : undefined
  const archived = Boolean(selectedDay)
  const savedLog = archiveResult?.day === selectedDay ? archiveResult.log : null
  const loadingArchive = archived && archiveResult?.day !== selectedDay
  const activityEvents = dedupeActivityEvents(
    archived ? (savedLog?.activityEvents ?? []) : live.events,
  )
  const clips = archived
    ? (savedLog?.clipboardEvents ?? [])
    : live.clipboardEvents
  const chunks = archived ? (savedLog?.contentChunks ?? []) : live.contentChunks
  const startedMs = archived
    ? (savedLog?.sessionStartedMs ?? null)
    : live.sessionStartedMs
  const logReady = !archived || savedLog !== null
  const loading = isDesktop && !live.hydrated
  async function runAction(action: () => Promise<unknown>) {
    setActionPending(true)
    setActionError('')
    try {
      await action()
    } catch {
      setActionError(
        'Trace could not complete the action. Try again or reopen the app.',
      )
    } finally {
      setActionPending(false)
    }
  }
  useEffect(() => {
    let cancelled = false
    if (desktop)
      void desktop
        .listLogDays()
        .then((days) => {
          if (!cancelled) setSavedDays(days)
        })
        .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [desktop, live.dayKey])
  useEffect(() => {
    if (!desktop || !selectedDay) return
    let cancelled = false
    void desktop
      .getLogDay(selectedDay)
      .then((log) => {
        if (!cancelled) setArchiveResult({ day: selectedDay, log })
      })
      .catch(() => {
        if (!cancelled) setArchiveResult({ day: selectedDay, log: null })
      })
    return () => {
      cancelled = true
    }
  }, [desktop, selectedDay])
  const captureStates = [
    live.typingEnabled ? live.typingState : '',
    live.appTextEnabled ? live.appTextState : '',
  ]
  const recordingTyping = trackingOn && live.typingEnabled
  const current = activityEvents.find((e) => e.active) || activityEvents[0]
  const subtitle = useMemo(() => {
    if (!trackingOn) return 'Off'
    if (live.privacyLabel) return live.privacyLabel
    if (current?.title?.includes('(not recorded)')) return current.title
    if (current) return current.appName || current.title
    return 'On'
  }, [trackingOn, current, live.privacyLabel])
  const typingRunCount = live.contentChunks.filter(
    (chunk) => chunk.captureMethod === 'typing',
  ).length
  const appTextSnapshotCount = live.contentChunks.filter(
    (chunk) => chunk.captureMethod === 'app_text',
  ).length
  const conversationMessageCount = live.contentChunks.filter(
    (chunk) => chunk.captureMethod === 'conversation',
  ).length
  return (
    <div className={`shell${isDesktop ? ' shell--desktop' : ''}`}>
      <header className="titlebar">
        <div className="titlebar-drag" />
        <div className="titlebar-inner">
          <div className="brand-row">
            <div className="brand-copy">
              <h1 className="brand">Trace</h1>
              <p className="session-line">
                <span className="mono">
                  {archived
                    ? formatLogDay(selectedDay)
                    : sessionIdFrom(startedMs)}
                </span>
                <span className="dot" aria-hidden />
                <span>{archived ? 'Saved day' : subtitle}</span>
              </p>
            </div>
          </div>

          <div className="titlebar-actions">
            <button
              type="button"
              className="track-btn"
              data-on={recordingTyping}
              aria-pressed={recordingTyping}
              disabled={
                loading || actionPending || live.storageIssue === 'read'
              }
              onClick={() => {
                if (!desktop) setTrackingOn(!trackingOn)
                else
                  void runAction(async () => {
                    const result = recordingTyping
                      ? await desktop.setTracking(false)
                      : await desktop.startTextCapture()
                    setTrackingOn(result.tracking)
                  })
              }}
            >
              <span className="track-dot" aria-hidden />
              {recordingTyping ? 'Pause recording' : 'Record typing'}
            </button>
            <span className="recording-status" role="status">
              {!recordingTyping
                ? 'Typing paused'
                : live.typingState === 'permission'
                  ? 'Accessibility permission needed'
                  : live.typingState === 'private'
                    ? 'Paused in a private field'
                    : live.typingState === 'keyboard'
                      ? `Recording keys${live.typingApp ? ` in ${live.typingApp}` : ''} · Document text unavailable`
                      : live.typingState === 'unsupported'
                        ? 'No accessible input in this app'
                        : live.typingState === 'unavailable'
                          ? 'Capture unavailable — restart capture'
                          : live.typingState === 'starting'
                            ? 'Starting capture…'
                            : `Typing capture ready${live.typingApp ? ` in ${live.typingApp}` : ''}`}
            </span>
          </div>
        </div>
      </header>

      <div className="workspace">
        <aside className="sidebar" aria-label="Sections">
          {isDesktop ? (
            <div className="day-picker">
              <label className="sidebar-label" htmlFor="view-date">
                Viewing day
              </label>
              <div className="day-picker-controls">
                <button
                  type="button"
                  aria-label="Previous saved day"
                  disabled={dayIndex <= 0}
                  onClick={() => {
                    setArchiveResult(null)
                    setSelectedDay(availableDays[dayIndex - 1])
                  }}
                >
                  ‹
                </button>
                <input
                  id="view-date"
                  type="date"
                  value={selectedDate}
                  max={live.dayKey}
                  onChange={(event) => {
                    setArchiveResult(null)
                    setSelectedDay(
                      event.target.value === live.dayKey
                        ? ''
                        : event.target.value,
                    )
                  }}
                />
                <button
                  type="button"
                  aria-label="Next saved day"
                  disabled={
                    dayIndex < 0 || dayIndex >= availableDays.length - 1
                  }
                  onClick={() => {
                    setArchiveResult(null)
                    const next = availableDays[dayIndex + 1]
                    setSelectedDay(next === live.dayKey ? '' : next)
                  }}
                >
                  ›
                </button>
              </div>
              <span className="day-picker-hint">
                {selectedDay ? formatLogDay(selectedDay) : 'Today'}
              </span>
            </div>
          ) : (
            <p className="sidebar-label">Session</p>
          )}
          <nav className="side-nav">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className="side-link"
                aria-current={tab === t.id ? 'page' : undefined}
                onClick={() => setTab(t.id)}
              >
                <span className="side-name">{t.name}</span>
                <span className="side-hint">{t.hint}</span>
              </button>
            ))}
          </nav>
          <div className="sidebar-foot">
            <p>{activityEvents.length} focus events</p>
            <p>{clips.length} clipboard captures</p>
          </div>
        </aside>

        <main className="pane" key={tab + ':' + (selectedDay || live.dayKey)}>
          {loading && (
            <p className="empty-hint" role="status">
              {live.connectionError
                ? 'Trace could not load your logs. Reopen the app to retry.'
                : 'Loading today’s logs…'}
            </p>
          )}
          {actionError && (
            <p className="capture-alert" role="alert">
              {actionError}
            </p>
          )}
          {live.researchError && (
            <p className="capture-alert" role="alert">
              Keystroke history could not be saved. {live.researchError}
            </p>
          )}
          {!loading &&
            !archived &&
            isDesktop &&
            trackingOn &&
            !live.accessibilityOk && (
              <div className="capture-alert" role="status">
                <p className="capture-alert-copy">
                  Accessibility access is missing. App titles, paste detection,
                  and text capture may be incomplete.
                </p>
                <button
                  type="button"
                  className="track-btn"
                  onClick={() => void live.openAccessibilitySettings()}
                >
                  Open Accessibility Settings
                </button>
              </div>
            )}
          {live.storageIssue && (
            <p className="capture-alert" role="alert">
              {live.storageIssue === 'read'
                ? 'Trace could not open the log file. Tracking is paused. Reopen Trace to retry.'
                : live.storageIssue === 'recovered'
                  ? 'Trace preserved an unreadable log file and started a fresh log.'
                  : 'Trace could not save the latest entries. Keep the app open while you check available disk space.'}
            </p>
          )}
          {!archived &&
            trackingOn &&
            (live.clipboardUnavailable ||
              captureStates.includes('unavailable')) && (
              <div className="capture-alert" role="status">
                <p className="capture-alert-copy">
                  {live.clipboardUnavailable
                    ? 'Clipboard capture stopped.'
                    : 'Text capture could not start.'}
                </p>
                <button
                  type="button"
                  className="track-btn"
                  disabled={actionPending}
                  onClick={() => {
                    if (desktop)
                      void runAction(async () => {
                        const result = await desktop.restartCapture()
                        if (!result.ok) throw new Error('Capture unavailable')
                      })
                  }}
                >
                  Restart capture
                </button>
              </div>
            )}
          {!logReady && tab !== 'settings' && (
            <p className="empty-hint" role="status">
              {loadingArchive
                ? 'Loading saved day…'
                : 'Could not load this saved day.'}
            </p>
          )}
          {(!archived || tab === 'settings') &&
            isDesktop &&
            trackingOn &&
            (live.typingEnabled || live.appTextEnabled) &&
            (live.typingState === 'permission' ||
              live.appTextState === 'permission') && (
              <div className="capture-alert" role="alert">
                <div>
                  <p className="capture-alert-title">
                    Text capture needs permission
                  </p>
                  <p className="capture-alert-copy">
                    If Trace is already enabled in macOS, repair its approval.
                    Trace will reopen, then macOS will ask you to turn on Trace
                    in Accessibility.
                  </p>
                </div>
                <div className="capture-permission-actions">
                  <button
                    type="button"
                    className="track-btn"
                    disabled={actionPending}
                    onClick={() => {
                      if (desktop)
                        void runAction(async () => {
                          const result = await desktop.repairAccessibility()
                          if (!result.ok)
                            throw new Error('Accessibility repair unavailable')
                        })
                    }}
                  >
                    Repair Accessibility Access
                  </button>
                  <button
                    type="button"
                    className="track-btn"
                    onClick={() => void live.openAccessibilitySettings()}
                  >
                    Open Accessibility Settings
                  </button>
                  <button
                    type="button"
                    className="track-btn"
                    onClick={() => setTab('settings')}
                  >
                    Settings
                  </button>
                </div>
              </div>
            )}
          {!loading && logReady && tab === 'overview' && (
            <OverviewTab
              events={activityEvents}
              sessionStartedMs={startedMs}
              trackingOn={trackingOn}
              archived={archived}
            />
          )}
          {!loading && logReady && tab === 'content' && (
            <ContentTab
              chunks={chunks}
              dayKey={selectedDay || live.dayKey}
              clips={clips}
              trackingOn={trackingOn}
              archived={archived}
              onOpenSettingsTab={() => setTab('settings')}
            />
          )}
          {!loading && logReady && tab === 'activity' && (
            <ActivityTab
              events={activityEvents}
              trackingOn={trackingOn}
              archived={archived}
            />
          )}
          {tab === 'settings' && (
            <SettingsTab
              selectedDay={selectedDay}
              trackingOn={trackingOn}
              isDesktop={isDesktop}
              typingEnabled={live.typingEnabled}
              typingState={live.typingState}
              typingError={live.typingError}
              appTextEnabled={live.appTextEnabled}
              appTextState={live.appTextState}
              typingRunCount={typingRunCount}
              appTextSnapshotCount={appTextSnapshotCount}
              conversationMessageCount={conversationMessageCount}
              onToggleTyping={(enabled) => void live.toggleTyping(enabled)}
              onToggleAppText={(enabled) => void live.toggleAppText(enabled)}
            />
          )}
        </main>
      </div>
    </div>
  )
}
