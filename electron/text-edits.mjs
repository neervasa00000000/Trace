export function diffText(before, after) {
  const a = Array.from(before),
    b = Array.from(after)
  let prefix = 0,
    suffix = 0
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix])
    prefix++
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  )
    suffix++
  const old = a.slice(prefix, a.length - suffix),
    next = b.slice(prefix, b.length - suffix)
  const parts = []
  const push = (type, text) => {
    if (!text) return
    if (parts.at(-1)?.type === type) parts.at(-1).text += text
    else parts.push({ type, text })
  }
  push('equal', a.slice(0, prefix).join(''))
  let precise = true
  if (!old.length) push('insert', next.join(''))
  else if (!next.length) push('delete', old.join(''))
  else if (
    old.length * next.length > 400000 ||
    old.length + next.length > 65535
  ) {
    precise = false
    push('delete', old.join(''))
    push('insert', next.join(''))
  } else {
    const dp = Array.from(
      { length: old.length + 1 },
      () => new Uint16Array(next.length + 1),
    )
    for (let i = old.length - 1; i >= 0; i--)
      for (let j = next.length - 1; j >= 0; j--) {
        dp[i][j] =
          old[i] === next[j]
            ? dp[i + 1][j + 1] + 1
            : Math.max(dp[i + 1][j], dp[i][j + 1])
      }
    let i = 0,
      j = 0
    while (i < old.length || j < next.length) {
      if (i < old.length && j < next.length && old[i] === next[j]) {
        push('equal', old[i])
        i++
        j++
      } else if (
        i < old.length &&
        (j === next.length || dp[i + 1][j] >= dp[i][j + 1])
      ) {
        push('delete', old[i++])
      } else push('insert', next[j++])
    }
  }
  push('equal', suffix ? a.slice(a.length - suffix).join('') : '')
  return { parts, precise }
}
export function documentEdits(before, after) {
  const { parts, precise } = diffText(before, after)
  const edits = []
  let position = 0,
    edit = null
  for (const part of parts) {
    if (part.type === 'equal') {
      if (edit) {
        edits.push(edit)
        edit = null
      }
      position += part.text.length
    } else {
      edit ??= { start: position, end: position, text: '' }
      if (part.type === 'delete') {
        position += part.text.length
        edit.end = position
      } else edit.text += part.text
    }
  }
  if (edit) edits.push(edit)
  return { edits, precise }
}
