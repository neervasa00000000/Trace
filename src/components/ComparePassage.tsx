import { useState } from 'react'
import { DiffText } from './DiffText'
export function ComparePassage() {
  const [original, setOriginal] = useState('')
  const [latest, setLatest] = useState('')
  const [comparing, setComparing] = useState(false)
  return (
    <details className="passage-compare">
      <summary>Compare two versions of a passage</summary>
      <p>
        Paste the original passage and its edited version. This comparison stays
        in this view.
      </p>
      {comparing ? (
        <>
          <h3>Changes</h3>
          {original === latest ? (
            <p>The two versions match.</p>
          ) : (
            <DiffText
              className="clip-simple-text"
              baseText={original}
              text={latest}
            />
          )}
          <button type="button" onClick={() => setComparing(false)}>
            Edit versions
          </button>
        </>
      ) : (
        <>
          <label>
            Original passage
            <textarea
              value={original}
              onChange={(event) => setOriginal(event.target.value)}
            />
          </label>
          <label>
            Edited passage
            <textarea
              value={latest}
              onChange={(event) => setLatest(event.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={!original.length}
            onClick={() => setComparing(true)}
          >
            Compare versions
          </button>
        </>
      )}
    </details>
  )
}
