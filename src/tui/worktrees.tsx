import { TextAttributes as Attr } from '@opentui/core'
import { useKeyboard } from '@opentui/react'
import { useState } from 'react'
import { clean } from '../core/diff'
import type { Worktree } from '../core/review'
import { palette as c } from '../theme/theme'
import { click, RowGap } from './controls'
import { clamp, clip } from './layout'
import { usePointer } from './pointer'

// The outer rows each paint half a line of padding and half a line of spacing.
const itemHeight = 4

export function worktreeLayout(w: number, h: number, count: number) {
  const top = h >= 24 ? 3 : h >= 8 ? 1 : 0
  // Leave the whole preview button visible, or cover the toolbar on narrow panels.
  const width = w >= 80 ? Math.min(64, w - 19) : w - 2
  const capacity = Math.max(1, Math.min(count, 8, Math.floor((h - top - 3) / itemHeight)))
  return { top, width, capacity, height: 3 + capacity * itemHeight }
}

export function WorktreeMenu({
  layout,
  items,
  current,
  onSelect,
}: {
  layout: ReturnType<typeof worktreeLayout>
  items: Worktree[]
  current: string
  onSelect: (path: string) => void
}) {
  const { top, width, height, capacity } = layout
  const pointer = usePointer()
  const [focus, setFocus] = useState(() => Math.max(0, items.findIndex((item) => item.path === current)))
  const [hovered, setHovered] = useState<string>()
  const [failed, setFailed] = useState<string>()
  const start = clamp(focus - Math.floor(capacity / 2), items.length - capacity)
  function move(n: number) {
    setHovered(undefined)
    setFocus((i) => clamp(i + n, items.length - 1))
  }
  function choose(item: Worktree) {
    if (item.unavailable) return
    try {
      onSelect(item.path)
    } catch {
      // The checkout may have disappeared while the menu was open.
      setFailed(item.path)
    }
  }
  useKeyboard((k) => {
    if (k.ctrl || k.meta) return
    if (k.name === 'up' || k.name === 'k') move(-1)
    if (k.name === 'down' || k.name === 'j') move(1)
    if (k.name === 'pageup') move(-capacity)
    if (k.name === 'pagedown') move(capacity)
    if (k.name === 'home') move(-Infinity)
    if (k.name === 'end') move(Infinity)
    if ((k.name === 'return' || k.name === 'space') && !k.repeated) choose(items[focus]!)
  })
  return (
    <box
      position="absolute"
      top={top}
      left={1}
      width={width}
      height={height}
      border
      borderStyle="rounded"
      borderColor={c.popup.border}
      backgroundColor={c.popup.background}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseScroll={(e) => {
        if (!pointer.scroll(e)) return
        if (e.scroll?.direction === 'up') move(-1)
        if (e.scroll?.direction === 'down') move(1)
      }}
    >
      <box height={1} flexDirection="row" paddingX={1} justifyContent="space-between">
        <text fg={c.ui.bright} attributes={Attr.BOLD}>
          Worktrees
        </text>
        <text fg={c.ui.secondary}>{focus + 1 + ' / ' + items.length}</text>
      </box>
      {items.slice(start, start + capacity).map((item, i) => {
        const active = current === item.path
        const focused = start + i === focus
        const disabled = item.unavailable || failed === item.path
        const bg = focused ? c.popup.active : hovered === item.path ? c.ui.buttonHover : c.popup.background
        const label = (disabled ? 'Unavailable · ' : '') + clean(item.branch)
        return (
          <box
            key={item.path}
            height={itemHeight}
            backgroundColor={bg}
            onMouseDown={click(() => choose(item))}
            {...pointer.hover(() => setHovered(item.path), () => setHovered(undefined))}
          >
            <RowGap width={width - 2} above={c.popup.background} below={bg} />
            <text
              selectable={false}
              fg={disabled ? c.ui.notice : active ? c.ui.accent : c.ui.bright}
              attributes={active ? Attr.BOLD : 0}
            >
              {(active ? ' ✓ ' : '   ') + clip(label, width - 6, !disabled)}
            </text>
            <text selectable={false} fg={c.ui.secondary}>
              {'   ' + clip(clean(item.path), width - 6, true)}
            </text>
            <RowGap width={width - 2} above={bg} below={c.popup.background} />
          </box>
        )
      })}
    </box>
  )
}
