import { TextAttributes as Attr, type MouseEvent } from '@opentui/core'
import { useState } from 'react'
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
