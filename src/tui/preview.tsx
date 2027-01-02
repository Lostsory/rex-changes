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
import { clamp, clip, previewSlice } from './layout'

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

const bold = Attr.BOLD

export function PreviewLine({
  plain,
  syntax,
  matches,
  line,
  width,
  codeWidth,
  singleGutter,
  pan,
  digits,
}: {
  plain: boolean
  syntax?: Highlight[]
  matches?: Matches
  line: Line
  width: number
  codeWidth: number
  singleGutter: boolean
  pan: number
  digits: number
}) {
  const { type, body } = line
  const { code, offset, pad } = previewSlice(body, pan, codeWidth)
  function paint(bg?: string) {
    if (!syntax && !line.mark && !matches) return code
    // Diff marks count code points, while Prism and Find use UTF-16 offsets.
    let mark: [number, number] | undefined
    if (line.mark) {
      const chars = Array.from(body)
      const column = (n: number) => clamp(chars.slice(0, n).join('').length - offset, code.length)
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
        <box width={2 + pad} />
        <text
          flexGrow={1}
          height={1}
          fg={c.ui.text}
          selectable
          selectionBg={c.ui.accent}
          selectionFg={c.ui.background}
        >
          {paint()}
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
    singleGutter ? number(line.after ?? line.before) : number(line.before) + ' ' + number(line.after)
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
      <text selectable={false} fg={accent}>{' ' + sign + ' '.repeat(1 + pad)}</text>
      <text
        flexGrow={1}
        height={1}
        fg={added ? c.diff.addedText : deleted ? c.diff.removedText : c.ui.text}
        selectable
        selectionBg={c.ui.accent}
        selectionFg={c.ui.background}
      >
        {paint(added ? c.diff.addedHighlight : c.diff.removedHighlight)}
      </text>
    </box>
  )
}
