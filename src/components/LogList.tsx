import { useState, type ReactNode } from 'react'
const pageSize = 25
export function LogList<T>({
  rows,
  className,
  label,
  renderRow,
}: {
  rows: T[]
  className: string
  label?: string
  renderRow: (row: T) => ReactNode
}) {
  const [limit, setLimit] = useState(pageSize)
  const shown = Math.min(rows.length, limit)
  return (
    <>
      <ul className={className} aria-label={label}>
        {rows.slice(0, limit).map(renderRow)}
      </ul>
      {shown < rows.length && (
        <div className="log-list-footer">
          <span role="status">
            {shown} of {rows.length} entries
          </span>
          <button
            type="button"
            className="clip-clear-btn"
            onClick={() => setLimit((n) => n + pageSize)}
          >
            Show older entries
          </button>
        </div>
      )}
    </>
  )
}
