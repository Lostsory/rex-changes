export const clean = (s: string) =>
  s.replaceAll('\t', '    ').replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '�')

export type Line = {
  type: 'section' | 'meta' | 'hunk' | 'add' | 'del' | 'context'
  body: string
  before?: number
  after?: number
  mark?: [number, number]
}

// Only pair equal-sized runs. Unrelated rewrites are clearer with a single tint.
function markReplacements(lines: Line[]) {
  let i = 0
  while (i < lines.length) {
    if (lines[i]?.type !== 'del') {
      i++
      continue
    }
    const first = i
    while (lines[i]?.type === 'del') i++
    const added = i
    while (lines[i]?.type === 'add') i++
    if (added - first !== i - added) continue
    for (let j = 0; j < i - added; j++) {
      const a = lines[first + j]!,
        b = lines[added + j]!
      if (Math.max(a.body.length, b.body.length) > 512) continue
      const x = Array.from(a.body),
        y = Array.from(b.body)
      let left = 0,
        right = 0
      const len = Math.min(x.length, y.length)
      while (left < len && x[left] === y[left]) left++
      while (right < len - left && x.at(-1 - right) === y.at(-1 - right)) right++
      if (left + right < 3) continue
      a.mark = [left, x.length - right]
      b.mark = [left, y.length - right]
    }
  }
}

// Each diff section has its own old/new numbering. Keep literal +++/--- inside hunks.
export function parseDiff(raw: string[]): Line[] {
  const lines: Line[] = []
  let old = 0,
    next = 0,
    hunk = false
  for (const line of raw) {
    const s = clean(line)
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)/.exec(s)
    if (s.startsWith('── ')) {
      hunk = false
      lines.push({ type: 'section', body: s.slice(3) })
    } else if (header) {
      const start = Number(header[1]) + Number(header[2] === '0')
      const skipped = hunk ? start - old : 0
      old = start
      next = Number(header[3]) + Number(header[4] === '0')
      hunk = true
      const body =
        skipped > 0
          ? skipped + (skipped === 1 ? ' unchanged line' : ' unchanged lines')
          : header[5]!.trim()
      lines.push({ type: 'hunk', body })
    } else if (hunk && s.startsWith('+')) {
      lines.push({ type: 'add', body: s.slice(1), after: next++ })
    } else if (hunk && s.startsWith('-')) {
      lines.push({ type: 'del', body: s.slice(1), before: old++ })
    } else if (hunk && s.startsWith(' ')) {
      lines.push({ type: 'context', body: s.slice(1), before: old++, after: next++ })
    } else if (!s.startsWith('--- ') && !s.startsWith('+++ ')) {
      lines.push({ type: 'meta', body: s || 'Empty file' })
    }
  }
  markReplacements(lines)
  return lines
}
