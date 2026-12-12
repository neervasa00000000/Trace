import { useMemo, useState } from 'react'
import { contentRows, filterRows, rowApps } from '../data/contentRows.mjs'
import { useTypingSessions } from '../hooks/useTypingSessions'
import { KeyHistory } from './KeyHistory'
import { LogList } from './LogList'
import { LABEL_META, type ClipboardEvent, type TextChunk } from '../data/types'
import { DiffText, RevisionSummary } from './DiffText'
import { ClipboardEntry } from './ClipboardEntry'
import { CaptureContext } from './CaptureContext'
const filters = {
  typed: 'My typing',
  ai: 'AI replies',
  clipboard: 'Copies and pastes',
  all: 'All entries',
}
type Filter = keyof typeof filters
export function CapturedText({
  chunk,
  dayKey,
}: {
  chunk: TextChunk
  dayKey: string
}) {
  const meta = LABEL_META[chunk.label]
  const baseline = chunk.originalText ?? chunk.baseText
  const typed = chunk.label === 'own' || chunk.label === 'user_message'
  const chat = chunk.label === 'user_message' || chunk.label === 'ai_reply'
  const keyboardText =
    chunk.keyboardText ??
    (chunk.captureMode === 'keyboard' ? chunk.text : undefined)
  return (
    <li>
      <span className="mono time">{chunk.startedAt}</span>
      <span className={`chip chip--${meta.tone}`}>
        {typed ? 'TYPED' : meta.short}
      </span>
      <div className="activity-copy">
        <details className="entry-context">
          <summary>
            <strong>
              {chunk.conversationProvider ||
                chunk.sourceApp ||
                'Unknown source'}
            </strong>
            {chunk.conversationProvider &&
              chunk.sourceApp &&
              chunk.conversationProvider !== chunk.sourceApp && (
                <> in {chunk.sourceApp}</>
              )}
          </summary>
          <dl className="capture-route">
            <CaptureContext
              label={
                typed ? 'Typed in' : chat ? 'Conversation in' : 'Captured from'
              }
              app={chunk.sourceApp}
              title={chunk.sourceTitle}
              url={chunk.sourceUrl}
            />
          </dl>
          {chunk.captureMethod === 'clipboard' && chunk.sourceHint && (
            <p className="capture-title">{chunk.sourceHint}</p>
          )}
          {chunk.label === 'user_message' && (
            <p className="edit-tracking-note">
              Identified from a conversation; this is not a keyboard capture.
            </p>
          )}
        </details>
        {chunk.captureMode === 'keyboard' && (
          <p className="edit-tracking-note">
            Keystroke transcript. Editing keys are shown explicitly.
          </p>
        )}
        {keyboardText !== undefined ? (
          <>
            <p className="clip-simple-text">{keyboardText}</p>
            {chunk.captureMode !== 'keyboard' && (
              <details className="field-text">
                <summary>Field text and changes</summary>
                {baseline !== undefined && baseline !== chunk.text ? (
                  <RevisionSummary before={baseline} after={chunk.text} />
                ) : (
                  <p className="clip-simple-text">
                    {chunk.text || 'Empty field'}
                  </p>
                )}
              </details>
            )}
          </>
        ) : baseline !== undefined && baseline !== chunk.text ? (
          <RevisionSummary before={baseline} after={chunk.text} />
        ) : (
          <DiffText className="clip-simple-text" text={chunk.text} />
        )}
        {chunk.transcriptTruncated && (
          <p className="edit-tracking-note">
            Transcript preview shortened. All recorded keys remain available
            below.
          </p>
        )}
        {chunk.typingSessionId && (
          <KeyHistory
            dayKey={dayKey}
            draftId={chunk.typingSessionId}
            count={chunk.keyCount}
          />
        )}
      </div>
      <span className="mono dwell">
        {chunk.keyCount !== undefined
          ? `${chunk.keyCount} keys`
          : `${chunk.wordCount ?? chunk.text.trim().split(/\s+/).filter(Boolean).length}w · ${chunk.charCount ?? chunk.text.length}c`}
      </span>
    </li>
  )
}
export function ContentTab({
  chunks,
  clips,
  trackingOn,
  dayKey = '',
  archived = false,
  onOpenSettingsTab,
}: {
  dayKey?: string
  chunks: TextChunk[]
  clips: ClipboardEvent[]
  trackingOn: boolean
  archived?: boolean
  onOpenSettingsTab?: () => void
}) {
  const [filter, setFilter] = useState<Filter>('typed')
  const [app, setApp] = useState('')
  const [query, setQuery] = useState('')
  const history = useTypingSessions(dayKey)
  const rows = useMemo(
    () => contentRows(chunks, clips, history.sessions),
    [chunks, clips, history.sessions],
  )
  const apps = [...new Set(rows.flatMap(rowApps))].sort((a, b) =>
    a.localeCompare(b),
  )
  const visible = filterRows(rows, { filter, app, query })
  const filtered = Boolean(app || query || filter !== 'typed')
  const resetFilters = () => {
    setFilter('typed')
    setApp('')
    setQuery('')
  }
  return (
    <section className="pane-section" aria-labelledby="content-heading">
      <header className="pane-head">
        <div>
          <h2 id="content-heading">
            {filter === 'typed' ? 'My typing' : 'Recorded content'}
          </h2>
          <p className="pane-sub">
            {archived ? 'Saved day' : 'Today'} · Drafts are saved as you type.
            Sending is not required.
          </p>
        </div>
        {clips.length > 0 && filter !== 'clipboard' && (
          <button
            type="button"
            className="clipboard-shortcut"
            onClick={() => {
              setFilter('clipboard')
              setApp('')
              setQuery('')
            }}
          >
            Copies &amp; pastes ({clips.length})
            {clips.some((event) => event.editedAtMs)
              ? ` · ${clips.filter((event) => event.editedAtMs).length} edited`
              : ''}
          </button>
        )}
      </header>
      <div
        className="content-filters"
        role="search"
        aria-label="Filter recorded content"
      >
        <label>
          Show
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value as Filter)}
          >
            {Object.entries(filters).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          App
          <select value={app} onChange={(event) => setApp(event.target.value)}>
            <option value="">All apps</option>
            {apps.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="content-search">
          Search text
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find text, an app, or a window"
          />
        </label>
        {filtered && (
          <button type="button" onClick={resetFilters}>
            Reset filters
          </button>
        )}
      </div>
      <p className="pane-sub" role="status">
        {visible.length} {visible.length === 1 ? 'entry' : 'entries'}
        {history.loading ? ' · Loading saved keys…' : ''}
      </p>
      {history.error && (
        <p className="capture-alert" role="alert">
          {history.error}{' '}
          <button type="button" onClick={history.retry}>
            Retry
          </button>
        </p>
      )}
      {visible.length === 0 ? (
        <div className="empty-hint" role="status">
          {filtered ? (
            'No matching entries. Try another app or search, or reset the filters.'
          ) : archived ? (
            'No typing recorded for this day'
          ) : trackingOn ? (
            <>
              No typing captured yet. Use Record typing, or check{' '}
              <button
                type="button"
                className="text-link"
                onClick={onOpenSettingsTab}
              >
                Settings
              </button>
              .
            </>
          ) : (
            'Use Record typing to save your typing, including unsent drafts.'
          )}
        </div>
      ) : (
        <LogList
          key={filter + app + query}
          className="activity-list content-list"
          label="Captured content"
          rows={visible}
          renderRow={(row) =>
            row.type === 'clipboard' ? (
              <ClipboardEntry key={row.event.id} event={row.event} />
            ) : (
              <CapturedText
                key={row.chunk.id}
                chunk={row.chunk}
                dayKey={dayKey}
              />
            )
          }
        />
      )}
    </section>
  )
}
