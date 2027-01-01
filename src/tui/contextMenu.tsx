import { useKeyboard } from '@opentui/react'
import { useState } from 'react'
import { palette as c } from '../theme/theme'
import { click } from './controls'
import { clamp } from './layout'
import { usePointer } from './pointer'

export type MenuTarget = { kind: 'tree' | 'tab'; path: string; x: number; y: number }
export type MenuAction = { label: string; run: () => void; disabled?: boolean; shortcut?: string }

export function contextLayout(target: MenuTarget, groups: MenuAction[][], w: number, h: number) {
  const width = 25
  const actions = groups.flat()
  const separate = actions.length + groups.length + 1 <= h
  const rows = separate ? groups.flatMap((group, i) => i ? [undefined, ...group] : group) : actions
  const height = rows.length + 2
  const left = clamp(target.x, w - width)
  const above = target.y + height >= h && target.y >= height
  const top = above ? target.y - height : clamp(target.y + 1, h - height)
  return { left, top, width, height, rows }
}

export function ContextMenu({ layout }: { layout: ReturnType<typeof contextLayout> }) {
  const { rows, ...bounds } = layout
  const pointer = usePointer()
  const [focus, setFocus] = useState(-1)
  function move(step: number) {
    let i = focus < 0 && step < 0 ? rows.length : focus
    for (let n = 0; n < rows.length; n++) {
      i = (i + step + rows.length) % rows.length
      const item = rows[i]
      if (item && !item.disabled) return setFocus(i)
    }
  }
  useKeyboard((key) => {
    if (key.ctrl || key.meta) return
    if (key.name === 'up' || key.name === 'k') move(-1)
    if (key.name === 'down' || key.name === 'j') move(1)
    const item = rows[focus]
    if ((key.name === 'return' || key.name === 'space') && !key.repeated && !item?.disabled)
      item?.run()
  })
  return (
    <box
      position="absolute"
      {...bounds}
      border
      borderStyle="rounded"
      borderColor={c.popup.border}
      backgroundColor={c.popup.background}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {rows.map((item, i) => {
        if (!item) return (
          <text key={i} selectable={false} fg={c.popup.border}>{'─'.repeat(bounds.width - 2)}</text>
        )
        const active = !item.disabled && focus === i
        return (
          <box
            key={item.label}
            height={1}
            flexDirection="row"
            paddingX={1}
            justifyContent="space-between"
            backgroundColor={active ? c.popup.active : c.popup.background}
            onMouseDown={item.disabled ? undefined : click(item.run)}
            {...pointer.hover(() => setFocus(i), () => setFocus((n) => n === i ? -1 : n))}
          >
            <text selectable={false} fg={item.disabled ? c.ui.dim : active ? c.ui.bright : c.ui.text}>
              {item.label}
            </text>
            {item.shortcut && <text selectable={false} fg={c.popup.keyText}>{item.shortcut}</text>}
          </box>
        )
      })}
    </box>
  )
}
