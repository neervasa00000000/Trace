import type { ClipboardEvent } from '../data/types'
import { aiSourceLabel, CaptureContext } from './CaptureContext'
import { DiffText, RevisionSummary } from './DiffText'
export function ClipboardEntry({ event }: { event: ClipboardEvent }) {
  const edited = event.provenance === 'modified_after_paste'
  const aiSource = aiSourceLabel(event)
  const source =
    !event.sourceApp || event.sourceApp === 'Unknown'
      ? 'Unknown source'
      : event.sourceApp
  const destination = event.targetApp || 'Unknown destination'
  const isPaste = event.action === 'paste'
  const sameApp =
    isPaste && source !== 'Unknown source' && source === destination
  const sameLocation =
    sameApp &&
    event.sourceTitle === event.targetTitle &&
    event.sourceUrl === event.targetUrl &&
    (event.sourceKind === event.targetKind ||
      !event.sourceKind ||
      !event.targetKind)
  return (
    <li>
      <span className="mono time">{event.at}</span>
      <span className={`clip-action clip-action--${event.action}`}>
        {edited ? 'EDITED PASTE' : event.action === 'copy' ? 'COPY' : 'PASTE'}
      </span>
      <div className="activity-copy">
        <details className="entry-context">
          <summary>
            {sameApp ? (
              <>
                Copied and pasted in <strong>{source}</strong>
              </>
            ) : (
              <>
                From <strong>{source}</strong>
                {isPaste && (
                  <>
                    {' '}
                    <span aria-hidden="true">→</span>
                    <span className="sr-only"> to </span>{' '}
                    <strong>{destination}</strong>
                  </>
                )}
              </>
            )}
          </summary>
          {aiSource && <p>{aiSource}</p>}
        </details>
        <dl className="capture-route">
          <CaptureContext
            label={sameLocation ? 'Copy and paste location' : 'Copied from'}
            app={event.sourceApp}
            title={event.sourceTitle}
            url={event.sourceUrl}
            kind={
              event.sourceKind || (sameLocation ? event.targetKind : undefined)
            }
          />
          {isPaste && !sameLocation && (
            <CaptureContext
              label="Pasted into"
              app={event.targetApp}
              title={event.targetTitle}
              url={event.targetUrl}
              kind={event.targetKind}
            />
          )}
        </dl>
        {event.imageDataUrl && (
          <img
            src={event.imageDataUrl}
            alt="Copied clipboard image"
            className="clip-image"
          />
        )}
        {edited && event.originalText !== undefined ? (
          <RevisionSummary
            baselineLabel="Pasted text"
            before={event.originalText}
            after={event.text}
            elapsedMs={
              event.editedAtMs === undefined
                ? undefined
                : event.editedAtMs - event.atMs
            }
          />
        ) : (
          <DiffText
            className="clip-simple-text"
            text={event.text}
            baseText={event.originalText}
          />
        )}
        {event.editTracking === 'unavailable' && (
          <p className="edit-tracking-note">
            Trace could not match further edits to this paste.
          </p>
        )}
      </div>
      <span className="mono dwell">
        {event.wordCount}w · {event.charCount}c
      </span>
    </li>
  )
}
