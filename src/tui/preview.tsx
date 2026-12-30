import { TextAttributes as Attr, type MouseEvent } from '@opentui/core'
import { useBlur } from '@opentui/react'
import { useRef, useState } from 'react'
import { clean, type Line } from '../core/diff'
import type { PreviewMode } from '../core/review'
import { usePointer } from './pointer'
import { palette as c } from '../theme/theme'
import { Button } from './controls'
import { markMatches, type Matches } from './find'
import { syntaxParts, type Highlight } from './syntax'
import { clamp, clip } from './layout'

export type DisplayMode = PreviewMode | 'markdown' | 'image'

export function previewTabs(
  changed: boolean,
  markdown: boolean,
  width: number,
  mode: DisplayMode,
  image?: 'svg' | 'raster'
) {
  const compact = (markdown || image) && changed && width < 32
  const tabs: [DisplayMode, string][] = []
  if (image !== 'raster') tabs.push(['file', ' File '])
  if (changed) tabs.push(['diff', ' Diff '])
  if (changed && image !== 'raster') tabs.push(['full', compact ? ' Full ' : ' Full Diff '])
  if (markdown) tabs.push(['markdown', compact ? ' MD ' : ' Preview '])
  if (image) tabs.push(['image', ' Image '])
  const labels = tabs.reduce((n, [, label]) => n + label.length, 0)
  const contextVisible = mode === 'diff' && image !== 'raster' && width >= labels + 17
  return { tabs, contextVisible, width: labels + (contextVisible ? 16 : 0) }
}

export function PreviewModes({
  mode,
  context,
  layout,
  onChange,
}: {
  mode: DisplayMode
  context: number
  layout: ReturnType<typeof previewTabs>
  onChange: (mode: DisplayMode, context: number) => void
}) {
  return (
    <box height={1} flexDirection="row" flexShrink={0}>
      {layout.tabs.map(([id, label]) => (
        <Button key={id} label={label} active={mode === id} onPress={() => onChange(id, context)} />
      ))}
      {layout.contextVisible && (
        <box height={1} flexDirection="row" paddingLeft={2}>
          <Button label=" − " onPress={() => onChange(mode, context - 1)} />
          <text fg={c.ui.secondary}>{context + (context === 1 ? ' line' : ' lines')}</text>
          <Button label=" + " onPress={() => onChange(mode, context + 1)} />
        </box>
      )}
    </box>
  )
}

export function PreviewTitle({ path, width }: { path: string; width: number }) {
  const label = clip(clean(path), width, true)
  const split = label.lastIndexOf('/') + 1
  return (
    <text height={1} width={width} fg={c.ui.secondary}>
      {label.slice(0, split)}
      <span fg={c.ui.bright} attributes={Attr.BOLD}>
        {label.slice(split)}
      </span>
    </text>
  )
}

export function PreviewDivider({
  columns,
  length,
  onResize,
}: {
  columns: boolean
  length: number
  onResize: (position: number, commit: boolean) => void
}) {
  // Rex applies pointer overrides to the entire terminal. Keep feedback on the divider.
  const pointer = usePointer()
  const [hover, setHover] = useState(false)
  const [dragging, setDragging] = useState(false)
  const held = useRef(false)
  const position = (e: MouseEvent) => columns ? e.x : e.y
  const release = () => {
    held.current = false
    setDragging(false)
  }
  useBlur(release)
  const active = hover || dragging

  const grip = Math.min(columns ? 3 : 6, length)
  const start = Math.floor((length - grip) / 2)
  const stroke = columns ? '│\n' : '─'
  const handle = columns ? '┃\n' : '━'
  const width = columns ? 1 : length
  const height = columns ? length : 1
  return (
    <box
      height={height}
      width={width}
      flexShrink={0}
      {...pointer.hover(
        () => setHover(true),
        () => setHover(false)
      )}
      onMouseDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        held.current = true
        setDragging(true)
      }}
      onMouseDrag={(e) => {
        if (held.current && e.button === 0) onResize(position(e), false)
      }}
      onMouseDragEnd={(e) => {
        if (held.current) onResize(position(e), true)
        release()
      }}
      onMouseUp={release}
    >
      <text width={width} height={height} selectable={false} fg={active ? c.ui.accent : c.diff.divider}>
        {stroke.repeat(start)}
        <span fg={active ? c.ui.accent : c.diff.scrollThumb}>{handle.repeat(grip)}</span>
        {stroke.repeat(length - start - grip)}
      </text>
    </box>
  )
}

// A half-cell stroke with a two-column hit area. Keep the last cell clear
// so Rex doesn't extend the thumb into the padding at the edge of the pane.
export function PreviewScrollbar({
  height,
  total,
  offset,
  onSeek,
}: {
  height: number
  total: number
  offset: number
  onSeek: (line: number) => void
}) {
  const grip = useRef<number | null>(null)
  const pointer = usePointer()
  const [hover, setHover] = useState(false)
  const size = Math.min(height - 1, Math.max(2, Math.round((height * height) / total)))
  const travel = height - size
  const limit = total - height
  const top = Math.round((offset * travel) / limit)
  const seek = (e: MouseEvent) => {
    if (grip.current === null || !e.currentTarget) return
    const y = e.y - e.currentTarget.y - grip.current
    onSeek(Math.round((clamp(y, travel) * limit) / travel))
  }
  const press = (e: MouseEvent) => {
    if (e.button !== 0 || !e.currentTarget) return
    e.preventDefault()
    e.stopPropagation()
    const y = e.y - e.currentTarget.y
    if (y >= top && y < top + size) grip.current = y - top
    else {
      grip.current = Math.floor(size / 2)
      seek(e)
    }
  }
  const release = () => {
    grip.current = null
  }
  useBlur(release)
  const stroke = (length: number) => '▐\n'.repeat(length)
  return (
    <box
      width={2}
      height={height}
      onMouseDown={press}
      onMouseDrag={seek}
      onMouseUp={release}
      onMouseDragEnd={release}
      {...pointer.hover(
        () => setHover(true),
        () => setHover(false)
      )}
    >
      <text width={1} height={height} selectable={false} fg={c.diff.scrollTrack}>
        {stroke(top)}
        <span fg={hover ? c.ui.accent : c.diff.scrollThumb}>{stroke(size)}</span>
        {stroke(travel - top)}
      </text>
    </box>
  )
}

const bold = Attr.BOLD

export function PreviewLine({
  plain,
  syntax,
  matches,
  line,
  width,
  pan,
  digits,
}: {
  plain: boolean
  syntax?: Highlight[]
  matches?: Matches
  line: Line
  width: number
  pan: number
  digits: number
}) {
  const { type, body } = line
  const content = pan ? Array.from(body).slice(pan).join('') : body
  const offset = body.length - content.length
  function paint(code: string, bg?: string) {
    if (!syntax && !line.mark && !matches) return code
    // Diff marks and panning count code points, while Prism uses UTF-16 offsets.
    let mark: [number, number] | undefined
    if (line.mark) {
      const chars = Array.from(code)
      const column = (n: number) => chars.slice(0, Math.max(0, n - pan)).join('').length
      mark = [column(line.mark[0]), column(line.mark[1])]
    }
    const parts = syntaxParts(code, syntax, offset, mark, bg)
    return markMatches(parts, matches, offset).map(({ text, fg, bg }, i) => (
      <span key={i} fg={fg} bg={bg}>{text}</span>
    ))
  }
  if (plain) {
    const number = String(line.after ?? '').padStart(digits)
    return (
      <box height={1} flexDirection="row" paddingLeft={2}>
        <text fg={c.ui.dim} selectable={false}>
          {number + ' '}
        </text>
        <text fg={c.diff.divider} selectable={false}>
          │
        </text>
        <box width={2} />
        <text
          flexGrow={1}
          height={1}
          fg={c.ui.text}
          selectable
          selectionBg={c.ui.accent}
          selectionFg={c.ui.background}
        >
          {paint(clip(content, width - digits - 7))}
        </text>
      </box>
    )
  }
  if (type === 'section')
    return (
      <box height={1} backgroundColor={c.diff.context} paddingLeft={2}>
        <text selectable={false} fg={c.ui.accent} attributes={bold}>
          {clip(body, width - 3)}
        </text>
      </box>
    )
  if (type === 'meta' || type === 'hunk')
    return (
      <text selectable={false} height={1} fg={type === 'meta' ? c.ui.secondary : c.ui.dim}>
        {'  ' + clip(type === 'hunk' ? '⋯  ' + body : body, width - 3)}
      </text>
    )
  const added = type === 'add',
    deleted = type === 'del'
  const number = (v?: number) => String(v ?? '').padStart(digits)
  const gutter =
    width < 44 ? number(line.after ?? line.before) : number(line.before) + ' ' + number(line.after)
  const code = clip(content, width - gutter.length - 6)
  const sign = added ? '+' : deleted ? '−' : ' '
  const accent = added ? c.diff.added : deleted ? c.diff.removed : c.ui.dim
  return (
    <box
      height={1}
      flexDirection="row"
      backgroundColor={added ? c.diff.addedLine : deleted ? c.diff.removedLine : c.ui.background}
    >
      <text
        selectable={false}
        fg={c.ui.secondary}
        bg={added ? c.diff.addedGutter : deleted ? c.diff.removedGutter : c.diff.context}
      >
        {' ' + gutter + ' '}
      </text>
      <text selectable={false} fg={accent}>{' ' + sign + ' '}</text>
      <text
        flexGrow={1}
        height={1}
        fg={added ? c.diff.addedText : deleted ? c.diff.removedText : c.ui.text}
        selectable
        selectionBg={c.ui.accent}
        selectionFg={c.ui.background}
      >
        {paint(code, added ? c.diff.addedHighlight : c.diff.removedHighlight)}
      </text>
    </box>
  )
}
