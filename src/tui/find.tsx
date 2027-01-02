import type { InputRenderable, KeyEvent } from '@opentui/core'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { clean, type Line } from '../core/diff'
import { palette as c } from '../theme/theme'
import { Button } from './controls'
import { clamp } from './layout'

type Row = Line | { parts: { text: string }[]; wrapPrefix?: number }
type Match = { start: number; end: number; active: boolean }
type Group = { first: number; starts: number[]; rows: { index: number; start: number; prefix: number }[] }

// Store just the running hit count per row for text and diffs. Recompute column
// offsets for visible rows only. Soft-wrapped Markdown can span multiple rows.
export function findMatches(rows: Row[], query: string) {
  const ranges = new Map<number, { group: Group; offset: number }>()
  const counts = new Uint32Array(query ? rows.length + 1 : 0)
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
  const textOf = (line: Row) =>
    'body' in line ? line.body : line.parts.map((p) => clean(p.text)).join('')
  function startsIn(text: string) {
    const starts: number[] = []
    while (pattern.test(text)) starts.push(pattern.lastIndex - query.length)
    return starts
  }
  let total = 0
  if (query) {
    for (let i = 0; i < rows.length; i++) {
      const line = rows[i]!
      const first = i
      if ('body' in line) {
        if (line.type === 'context' || line.type === 'add' || line.type === 'del') {
          while (pattern.test(line.body)) total++
        }
      } else {
        let text = textOf(line)
        const segments = [{ index: i, start: 0, prefix: 0 }]
        while (i + 1 < rows.length) {
          const next = rows[i + 1]!
          if (!('parts' in next) || next.wrapPrefix === undefined) break
          segments.push({ index: ++i, start: text.length, prefix: next.wrapPrefix })
          text += textOf(next).slice(next.wrapPrefix)
        }
        const starts = startsIn(text)
        if (starts.length) {
          const group = { first: total, starts, rows: segments }
          for (const row of segments) ranges.set(row.index, { group, offset: row.start - row.prefix })
          total += starts.length
        }
      }
      for (let j = first; j <= i; j++) counts[j + 1] = total
    }
  }
  function locate(index: number) {
    if (index < 0 || index >= total) return
    let lo = 0, hi = rows.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (counts[mid + 1]! <= index) lo = mid + 1
      else hi = mid
    }
    const group = ranges.get(lo)?.group
    if (!group) return { row: lo, start: startsIn(textOf(rows[lo]!))[index - counts[lo]!]! }
    const at = group.starts[index - group.first]!
    const row = group.rows.findLast((r) => r.start <= at)!
    return { row: row.index, start: at - row.start + row.prefix }
  }
  function highlights(row: number, active: number) {
    const range = ranges.get(row)
    if (!query || !rows[row] || (!range && counts[row] === counts[row + 1])) return
    const line = rows[row]!
    const limit = 'parts' in line ? line.parts.reduce((n, p) => n + p.text.length, 0) : line.body.length
    const offset = range?.offset ?? 0
    const first = range?.group.first ?? counts[row]!
    const starts = range?.group.starts ?? startsIn(textOf(line))
    const hits: Match[] = []
    for (let i = 0; i < starts.length; i++) {
      const start = starts[i]! - offset
      if (start >= limit) break
      const end = Math.min(limit, start + query.length)
      const from = Math.max(start, 'parts' in line ? line.wrapPrefix ?? 0 : 0)
      if (end > from) hits.push({ start: from, end, active: first + i === active })
    }
    return hits
  }
  return { total, locate, highlights }
}

export type Matches = Match[] | undefined

// Layer matches over syntax and diff styles without changing selectable text.
export function markMatches<T extends { text: string }>(
  parts: T[], matches: Matches, offset = 0
): (T & { bg?: string; fg?: string })[] {
  if (!matches?.length) return parts
  const output: T[] = []
  let i = 0
  for (const part of parts) {
    const end = offset + part.text.length
    let cursor = offset
    while (i < matches.length) {
      const hit = matches[i]!
      if (hit.start >= end) break
      if (hit.end <= cursor) {
        i++
        continue
      }
      if (cursor < hit.start)
        output.push({ ...part, text: part.text.slice(cursor - offset, hit.start - offset) })
      output.push({
        ...part,
        text: part.text.slice(Math.max(cursor, hit.start) - offset, hit.end - offset),
        bg: hit.active ? c.find.current : c.find.other,
        fg: hit.active ? c.find.currentText : c.ui.bright,
      })
      cursor = Math.min(end, hit.end)
      if (hit.end > end) break
      i++
    }
    if (cursor < end) output.push({ ...part, text: part.text.slice(cursor - offset) })
    offset = end
  }
  return output
}

export function usePreviewFind(
  path: string | undefined, rows: Row[], width: number, height: number, codeWidth: number,
  offset: number, pan: number, maxPan: number, update: (position: { scroll: number; pan: number }) => void
) {
  const [search, setSearch] = useState<{ path: string; query: string; index: number }>()
  const input = useRef<InputRenderable>(null)
  const open = !!search && search.path === path
  const query = open ? search.query : ''
  const results = useMemo(() => findMatches(rows, query), [rows, query])
  const index = clamp(search?.index ?? 0, results.total - 1)
  useLayoutEffect(() => {
    if (!open) setSearch(undefined)
  }, [open])
  useLayoutEffect(() => {
    if (!open || !results.total) return
    const { row, start } = results.locate(index)!
    const line = rows[row]!
    let pan = 0
    if ('body' in line && Bun.stringWidth(line.body.slice(0, start + query.length)) > codeWidth) {
      const prefix = Bun.stringWidth(line.body.slice(0, start))
      const spare = Math.max(0, codeWidth - Bun.stringWidth(query))
      pan = clamp(prefix - Math.min(spare, Math.floor(codeWidth / 4)), maxPan)
    }
    update({ scroll: clamp(row - Math.floor(height / 2), rows.length - height), pan })
  }, [results, index, height, codeWidth, maxPan])

  function close() {
    setSearch(undefined)
  }
  function step(delta: number) {
    if (search && results.total)
      setSearch({ ...search, index: (index + delta + results.total) % results.total })
    input.current?.focus()
  }
  function handle(k: KeyEvent, takePreviewSelection: () => string) {
    if (!path) return false
    const shortcut = k.name === 'f' && (k.ctrl || k.super || k.meta)
    if (shortcut || (!open && k.sequence === '/')) {
      k.preventDefault()
      const text = takePreviewSelection()
      const selected = text.includes('\n') ? '' : text.slice(0, 512)
      if (open && input.current) {
        input.current.focus()
        // Setting value emits onInput and resets the match index before selectAll.
        if (selected) input.current.value = selected
        input.current.selectAll()
      } else {
        setSearch({ path, query: selected, index: 0 })
      }
      return true
    }
    if (!open) return false
    if (k.name === 'escape' || (k.ctrl && k.name === 'c')) {
      k.preventDefault()
      close()
    } else if (k.name === 'return' || k.name === 'up' || k.name === 'down') {
      k.preventDefault()
      step(k.shift || k.name === 'up' ? -1 : 1)
    }
    return true
  }
  const count = !query ? '' : results.total
    ? (index + 1) + '/' + results.total
    : width >= 36 ? 'No matches' : '0/0'
  const boxWidth = Math.min(width - 3, Math.max(34, Math.min(46, Math.round(width * 0.47))))
  const boxHeight = height >= 6 ? 3 : 1
  const compact = boxWidth < count.length + 22
  // Leave the scrollbar exposed. If the active match is underneath Find,
  // move the widget just below it without changing the preview's scroll range.
  let top = 0
  const hit = results.locate(index)
  if (hit && hit.row >= offset && hit.row - offset < boxHeight) {
    const line = rows[hit.row]!
    const text = 'body' in line ? line.body : line.parts.map((p) => p.text).join('')
    const prefix = text.slice(0, hit.start + query.length)
    const end = 'body' in line
      ? width - codeWidth + Bun.stringWidth(prefix) - pan
      : 2 + Bun.stringWidth(prefix)
    if (end > width - boxWidth - 2) top = Math.min(height - boxHeight, hit.row - offset + 1)
  }
  const overlay = open && (
    <box
      position="absolute"
      top={top}
      right={2}
      zIndex={5}
      width={boxWidth}
      height={boxHeight}
      flexDirection="row"
      borderStyle="rounded"
      borderColor={c.popup.border}
      border={boxHeight === 3}
      paddingLeft={1}
      backgroundColor={c.popup.background}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <input
        ref={input}
        focused
        flexGrow={1}
        minWidth={4}
        maxLength={512}
        value={query}
        placeholder={boxWidth >= 34 ? 'Search in preview' : 'Find…'}
        placeholderColor={c.ui.secondary}
        focusedBackgroundColor={c.ui.selection}
        focusedTextColor={c.ui.bright}
        onInput={(value) => setSearch({ path: search.path, query: value, index: 0 })}
      />
      <text selectable={false} fg={results.total ? c.ui.secondary : c.ui.notice}>{' ' + count + ' '}</text>
      <Button label={compact ? '↑ ' : ' ↑ '} onPress={() => step(-1)} />
      <Button label={compact ? '↓ ' : ' ↓ '} onPress={() => step(1)} />
      <Button label={compact ? '×' : ' × '} onPress={close} />
    </box>
  )
  return { open, overlay, handle, highlights: (row: number) => results.highlights(row, index) }
}
