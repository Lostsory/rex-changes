import { TextAttributes as Attr, type MouseEvent } from '@opentui/core'
import { useRef, useState } from 'react'
import { clean, type Line } from '../core/diff'
import type { PreviewMode } from '../core/review'
import { palette as c } from '../theme/theme'
import { Button, HeaderButton, type Action } from './controls'
import { Icon, fileIcon } from './icons'
import { clamp, clip } from './layout'

export function PreviewModes({
  mode,
  context,
  width,
  onChange,
}: {
  mode: PreviewMode
  context: number
  width: number
  onChange: (mode: PreviewMode, context: number) => void
}) {
  return (
    <box height={1} flexDirection="row" flexShrink={0}>
      <Button label=" File " active={mode === 'file'} onPress={() => onChange('file', context)} />
      <Button label=" Diff " active={mode === 'diff'} onPress={() => onChange('diff', context)} />
      <Button label=" Full Diff " active={mode === 'full'} onPress={() => onChange('full', context)} />
      {mode === 'diff' && width >= 40 && (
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

export function PreviewHeader({
  path,
  range,
  width,
  tall,
  onExpand,
  onClose,
}: {
  path: string
  range: string
  width: number
  tall: boolean
  onExpand: Action
  onClose: Action
}) {
  const [hint, setHint] = useState('')
  const icon = width >= 36
  // Leave the filename and both controls in place when showing the hover label.
  const room = width - 3 - (icon ? 3 : 0) - 8
  const info = hint || range
  const hintWidth = info && Bun.stringWidth(clean(path)) + info.length + 2 <= room ? info.length + 1 : 0
  return (
    <box
      height={tall ? 3 : 1}
      flexDirection="row"
      alignItems="center"
      backgroundColor={c.ui.header}
      paddingLeft={2}
      paddingRight={1}
    >
      {icon && (
        <box width={3} height={1}>
          <Icon name={fileIcon(path)} background={c.ui.header} />
        </box>
      )}
      <PreviewTitle path={path} width={room - hintWidth} />
      {hintWidth > 0 && <text fg={c.ui.secondary}>{info + ' '}</text>}
      <HeaderButton
        name="expand"
        tall={tall}
        onPress={onExpand}
        onHover={(over) => setHint(over ? 'Expand' : '')}
      />
      <HeaderButton
        name="close"
        tall={tall}
        onPress={onClose}
        onHover={(over) => setHint(over ? 'Close' : '')}
      />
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
  const stroke = (length: number) => '▐\n'.repeat(length)
  return (
    <box
      width={2}
      height={height}
      onMouseDown={press}
      onMouseDrag={seek}
      onMouseUp={release}
      onMouseDragEnd={release}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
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
  line,
  width,
  pan,
  digits,
}: {
  plain: boolean
  line: Line
  width: number
  pan: number
  digits: number
}) {
  const { type, body } = line
  const content = pan ? Array.from(body).slice(pan).join('') : body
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
        <text fg={c.ui.text} selectable>
          {clip(content, width - digits - 7)}
        </text>
      </box>
    )
  }
  if (type === 'section')
    return (
      <box height={1} backgroundColor={c.diff.context} paddingLeft={2}>
        <text fg={c.ui.accent} attributes={bold}>
          {clip(body, width - 3)}
        </text>
      </box>
    )
  if (type === 'meta' || type === 'hunk')
    return (
      <text height={1} fg={type === 'meta' ? c.ui.secondary : c.ui.dim}>
        {'  ' + clip(type === 'hunk' ? '⋯  ' + body : body, width - 3)}
      </text>
    )
  const added = type === 'add',
    deleted = type === 'del'
  const number = (v?: number) => String(v ?? '').padStart(digits)
  const gutter =
    width < 44 ? number(line.after ?? line.before) : number(line.before) + ' ' + number(line.after)
  const code = clip(content, width - gutter.length - 6)
  const chars = Array.from(code)
  const start = Math.max(0, (line.mark?.[0] ?? 0) - pan)
  const end = Math.max(0, (line.mark?.[1] ?? 0) - pan)
  const sign = added ? '+' : deleted ? '−' : ' '
  const accent = added ? c.diff.added : deleted ? c.diff.removed : c.ui.dim
  return (
    <box
      height={1}
      flexDirection="row"
      backgroundColor={added ? c.diff.addedLine : deleted ? c.diff.removedLine : c.ui.background}
    >
      <text
        fg={c.ui.secondary}
        bg={added ? c.diff.addedGutter : deleted ? c.diff.removedGutter : c.diff.context}
      >
        {' ' + gutter + ' '}
      </text>
      <text fg={accent}>{' ' + sign + ' '}</text>
      <text fg={added ? c.diff.addedText : deleted ? c.diff.removedText : c.ui.text} selectable>
        {chars.slice(0, start).join('')}
        <span bg={added ? c.diff.addedHighlight : c.diff.removedHighlight} fg={c.ui.bright}>
          {chars.slice(start, end).join('')}
        </span>
        {chars.slice(end).join('')}
      </text>
    </box>
  )
}
