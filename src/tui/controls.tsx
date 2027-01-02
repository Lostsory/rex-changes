import { TextAttributes as Attr, type MouseEvent } from '@opentui/core'
import { useBlur } from '@opentui/react'
import { useRef, useState } from 'react'
import { clamp } from './layout'
import { usePointer } from './pointer'
import { palette as c } from '../theme/theme'
import { Icon, type HeaderIcon } from './icons'

const bold = Attr.BOLD
export type Action = () => void
export function click(fn: Action) {
  return (e: MouseEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    fn()
  }
}

export function HeaderButton({
  name,
  onPress,
  onHover,
  tall,
  active,
}: {
  name: HeaderIcon
  onPress: Action
  onHover?: (over: boolean) => void
  tall: boolean
  active?: boolean
}) {
  const pointer = usePointer()
  const [over, setOver] = useState(false)
  const bg = active ? c.ui.selection : over ? c.ui.buttonHover : c.ui.header
  return (
    <box
      width={4}
      height={tall ? 3 : 1}
      alignItems="center"
      justifyContent="center"
      onMouseDown={click(onPress)}
      {...pointer.hover(
        () => {
          setOver(true)
          onHover?.(true)
        },
        () => {
          setOver(false)
          onHover?.(false)
        }
      )}
    >
      <box width={4} height={1} alignItems="center" backgroundColor={bg}>
        <Icon name={name} background={bg} />
      </box>
    </box>
  )
}

export function Button({
  label,
  onPress,
  active,
  onHover,
  tint = c.ui.secondary,
}: {
  label: string
  onPress: Action
  active?: boolean
  onHover?: (over: boolean) => void
  tint?: string
}) {
  const pointer = usePointer()
  const [over, setOver] = useState(false)
  return (
    <box
      height={1}
      flexShrink={0}
      flexDirection="row"
      alignItems="center"
      justifyContent="space-between"
      backgroundColor={over ? c.ui.buttonHover : active ? c.ui.selection : undefined}
      onMouseDown={click(onPress)}
      {...pointer.hover(
        () => {
          setOver(true)
          onHover?.(true)
        },
        () => {
          setOver(false)
          onHover?.(false)
        }
      )}
    >
      <text
        selectable={false}
        fg={active ? c.ui.accent : over ? c.ui.bright : tint}
        attributes={active ? bold : 0}
      >
        {label}
      </text>
    </box>
  )
}

// Keep both terminal edge cells neutral. Rex extends their background into
// the pane padding, even when a block glyph only paints part of the cell.
export function RowGap({
  width,
  above = c.ui.background,
  below = c.ui.background,
}: {
  width: number
  above?: string
  below?: string
}) {
  const edge =
    above === below ? ' ' : above === c.ui.background ? '▂' : below === c.ui.background ? '▆' : '▄'
  return (
    <text selectable={false} height={1} width={width} bg={above} fg={below}>
      {edge.repeat(width)}
    </text>
  )
}

// Track length is measured in cells. The viewport and offset count items,
// which can span more than one terminal row in the file list.
export function Scrollbar({
  horizontal = false,
  length,
  visible = length,
  total,
  offset,
  onSeek,
}: {
  horizontal?: boolean
  length: number
  visible?: number
  total: number
  offset: number
  onSeek: (offset: number) => void
}) {
  const grip = useRef<number | null>(null)
  const pointer = usePointer()
  const [hover, setHover] = useState(false)
  const [dragging, setDragging] = useState(false)
  const size = Math.min(length - 1, Math.max(horizontal ? 4 : 2, Math.round((length * visible) / total)))
  const travel = length - size
  const limit = total - visible
  const start = Math.round((offset * travel) / limit)
  const position = (e: MouseEvent) => horizontal ? e.x - e.currentTarget!.x : e.y - e.currentTarget!.y
  const seek = (e: MouseEvent) => {
    if (grip.current === null || !e.currentTarget) return
    const next = position(e) - grip.current
    onSeek(Math.round((clamp(next, travel) * limit) / travel))
  }
  const press = (e: MouseEvent) => {
    if (e.button !== 0 || !e.currentTarget) return
    e.preventDefault()
    e.stopPropagation()
    setDragging(true)
    const at = position(e)
    if (at >= start && at < start + size) grip.current = at - start
    else {
      grip.current = Math.floor(size / 2)
      seek(e)
    }
  }
  const release = () => {
    grip.current = null
    setDragging(false)
  }
  useBlur(release)
  const height = horizontal ? 1 : length
  // A terminal cell is roughly twice as tall as it is wide. Both axes
  // use the same physical thickness and distinguish the thumb by color.
  const stroke = horizontal ? '▂' : '▐\n'
  return (
    <box
      width={horizontal ? length : 2}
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
      <text width={horizontal ? length : 1} height={height} selectable={false} fg={c.diff.scrollTrack}>
        {stroke.repeat(start)}
        <span fg={hover || dragging ? c.ui.accent : c.diff.scrollThumb}>{stroke.repeat(size)}</span>
        {stroke.repeat(travel - start)}
      </text>
    </box>
  )
}
