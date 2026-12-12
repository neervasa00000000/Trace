import { ResearchSettings } from './ResearchSettings'
import { ComparePassage } from './ComparePassage'
type Props = {
  selectedDay: string
  trackingOn: boolean
  isDesktop: boolean
  typingEnabled: boolean
  typingState: string
  typingError: string
  appTextEnabled: boolean
  appTextState: string
  typingRunCount: number
  appTextSnapshotCount: number
  conversationMessageCount: number
  onToggleTyping: (enabled: boolean) => void
  onToggleAppText: (enabled: boolean) => void
}
export function SettingsTab({
  selectedDay,
  trackingOn,
  isDesktop,
  typingEnabled,
  typingState,
  typingError,
  appTextEnabled,
  appTextState,
  typingRunCount,
  appTextSnapshotCount,
  conversationMessageCount,
  onToggleTyping,
  onToggleAppText,
}: Props) {
  return (
    <section className="pane-section" aria-labelledby="settings-heading">
      <header className="pane-head">
        <div>
          <h2 id="settings-heading">Settings</h2>
          <p className="pane-sub">Capture preferences for this session</p>
        </div>
      </header>

      {!isDesktop ? (
        <div className="empty-hint">
          Capture settings are available in the Trace desktop app.
        </div>
      ) : (
        <details className="typing-controls typing-controls--settings">
          <summary>Advanced capture options</summary>
          <label>
            <input
              type="checkbox"
              checked={typingEnabled}
              disabled={!trackingOn}
              aria-describedby="typing-help typing-status"
              onChange={(event) => void onToggleTyping(event.target.checked)}
            />
            Capture typing in other apps
          </label>
          <p id="typing-help">
            Records keystrokes and keeps typing and edits together in supported
            fields. Secure fields and excluded apps are skipped.
          </p>
          <p id="typing-status" role="status">
            {!trackingOn
              ? 'Typing capture stopped.'
              : !typingEnabled
                ? 'Typing capture off.'
                : typingState === 'permission'
                  ? 'Typing is paused until macOS grants Accessibility access.'
                  : typingState === 'unsupported'
                    ? 'Paused: this app has not exposed a supported text field. In Cursor, enable Editor Accessibility Support in Settings.'
                    : typingState === 'keyboard'
                      ? 'Keystrokes are recording. This app does not expose document text; use the key history.'
                      : typingState === 'private'
                        ? 'Paused in a private field or excluded app.'
                        : typingState === 'unavailable'
                          ? 'Native capture could not start. Restart Trace.'
                          : typingState === 'starting'
                            ? 'Starting typing capture…'
                            : 'Typing monitor connected. Waiting for text input in an accessible field.'}
          </p>

          <label className="app-text-choice">
            <input
              type="checkbox"
              checked={appTextEnabled}
              disabled={!trackingOn}
              aria-describedby="app-text-help app-text-status"
              onChange={(event) => void onToggleAppText(event.target.checked)}
            />
            Capture app text and AI responses
          </label>
          <p id="app-text-help">
            Reads accessible text from the active window every 3 seconds. In
            supported chats, messages appear as TYPED or AI REPLY. Other
            observed text stays in background records and is hidden from
            Content.
          </p>
          <p id="app-text-status" role="status">
            {!trackingOn
              ? 'App text capture stopped.'
              : !appTextEnabled
                ? 'App text capture off.'
                : appTextState === 'permission'
                  ? 'Accessibility permission needed for app text capture.'
                  : appTextState === 'private'
                    ? 'App text paused in a private context.'
                    : appTextState === 'self'
                      ? 'Switch to another app to capture its text.'
                      : appTextState === 'unsupported'
                        ? 'No accessible document text in this window. Try another document or enable the editor’s accessibility support.'
                        : appTextState === 'unavailable'
                          ? 'Native capture could not start. Restart Trace.'
                          : appTextState === 'starting'
                            ? 'Starting app text capture…'
                            : 'App text capture connected.'}
          </p>

          <p>
            {typingRunCount} typing runs · {conversationMessageCount} chat
            messages · {appTextSnapshotCount} app text snapshots
          </p>
          {typingError && <p role="alert">{typingError}</p>}
        </details>
      )}
      <ComparePassage />
      {isDesktop && <ResearchSettings selectedDay={selectedDay} />}
    </section>
  )
}
