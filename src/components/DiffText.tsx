import { useState } from 'react'
import { diffText } from '../data/textDiff'
type Props = {
  text: string
  baseText?: string
  className?: string
  compact?: boolean
}
export function DiffText({
  text,
  baseText,
  className,
  compact = false,
}: Props) {
  if (baseText === undefined || baseText === text)
    return <p className={className}>{text}</p>
  const { parts } = diffText(baseText, text)
  function context(text: string, index: number) {
    if (!compact) return text
    const chars = Array.from(text)
    const leading = index > 0 ? 32 : 0
    const trailing = index < parts.length - 1 ? 32 : 0
    if (chars.length <= leading + trailing + 3) return text
    return (
      chars.slice(0, leading).join('') +
      ' … ' +
      (trailing ? chars.slice(-trailing).join('') : '')
    )
  }
  return (
    <p className={className}>
      {parts.map((part, index) =>
        part.type === 'insert' ? (
          <ins
            key={index}
            className="diff-insert"
            aria-label="Added or changed text"
          >
            {part.text}
          </ins>
        ) : part.type === 'delete' ? (
          <del key={index} className="diff-delete" aria-label="Removed text">
            {part.text}
          </del>
        ) : (
          <span key={index}>{context(part.text, index)}</span>
        ),
      )}
    </p>
  )
}
export function RevisionSummary({
  before,
  after,
  elapsedMs,
  baselineLabel = 'First recorded text',
}: {
  before: string
  after: string
  elapsedMs?: number
  baselineLabel?: string
}) {
  const [view, setView] = useState('changes')
  const seconds =
    elapsedMs === undefined ? null : Math.max(0, Math.round(elapsedMs / 1000))
  const duration =
    seconds === null
      ? ''
      : seconds < 60
        ? seconds + 's'
        : Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's'
  return (
    <div className="revision-summary">
      <label className="revision-view">
        <span className="sr-only">Passage view</span>
        <select value={view} onChange={(event) => setView(event.target.value)}>
          <option value="changes">Changes</option>
          <option value="before">{baselineLabel}</option>
          <option value="after">Latest text</option>
        </select>
      </label>
      {duration && (
        <small className="edit-tracking-note">
          {duration} from paste to last edit
        </small>
      )}
      {view === 'changes' ? (
        <DiffText
          compact
          className="clip-simple-text"
          baseText={before}
          text={after}
        />
      ) : (
        <p className="clip-simple-text">
          {(view === 'before' ? before : after) || 'Empty passage'}
        </p>
      )}
    </div>
  )
}
