import { TextAttributes as Attr } from '@opentui/core'
import { basename } from 'node:path'
import { useEffect, useLayoutEffect, useState } from 'react'
import { clean } from '../core/diff'
import type { FileChange } from '../core/review'
import { usePointer } from './pointer'
import { palette as c } from '../theme/theme'
import { click } from './controls'
import { fileIcon, Icon } from './icons'
import { clamp, clip } from './layout'
import type { DisplayMode } from './preview'

type View = { scroll: number; pan: number; context: number; mode?: DisplayMode }
const initial: View = { scroll: 0, pan: 0, context: 3 }

// Store only view state. The active document is always read from the latest snapshot.
export function useFileTabs(allFiles: FileChange[], files: FileChange[], current?: string) {
  const [opened, setOpened] = useState(() => new Map<string, View>())
  useEffect(() => {
    if (!opened.size) return
    const available = new Set(allFiles.map((f) => f.path))
    setOpened((tabs) => {
      const remaining = new Map([...tabs].filter(([path]) => available.has(path)))
      return remaining.size === tabs.size ? tabs : remaining
    })
  }, [allFiles])
  const visible = files === allFiles ? undefined : new Set(files.map((f) => f.path))
  const paths = [...opened.keys()].filter((p) => !visible || visible.has(p))
  // Keyboard and wheel navigation share one temporary slot until explicitly opened.
  if (current && !opened.has(current)) paths.push(current)
  function open(path: string, mode: DisplayMode, jump = false) {
    setOpened((tabs) => {
      const existing = tabs.get(path)
      if (existing && !jump) return tabs
      return new Map(tabs).set(path, { ...(existing ?? initial), mode, pan: 0 })
    })
  }
  function update(patch: Partial<View> | ((view: View) => Partial<View>)) {
    if (!current) return
    setOpened((tabs) => {
      const view = tabs.get(current) ?? initial
      const next = typeof patch === 'function' ? patch(view) : patch
      return new Map(tabs).set(current, { ...view, ...next })
    })
  }
  function close(path: string) {
    setOpened((tabs) => {
      const next = new Map(tabs)
      next.delete(path)
      return next
    })
  }
  return { paths, view: (current && opened.get(current)) || initial, open, update, close }
}

type TabProps = {
  paths: string[]
  current: string
  width: number
  tall: boolean
  onSelect: (path: string) => void
  onClose: (path: string) => void
  onHint: (hint: string) => void
}

function TabButton({ label, onPress, tall }: { label: string; onPress: () => void; tall: boolean }) {
  const pointer = usePointer()
  const [over, setOver] = useState(false)
  return (
    <box
      width={3}
      height={tall ? 3 : 1}
      justifyContent="center"
      alignItems="center"
      onMouseDown={click(onPress)}
      {...pointer.hover(
        () => setOver(true),
        () => setOver(false)
      )}
    >
      <text
        fg={over ? c.ui.bright : c.ui.secondary}
        bg={over ? c.ui.buttonHover : undefined}
        selectable={false}
      >
        {' ' + label + ' '}
      </text>
    </box>
  )
}

function tabLabels(paths: string[]) {
  const names = paths.map((p) => basename(p))
  return names.map((name, i) => {
    if (names.indexOf(name) === names.lastIndexOf(name)) return clean(name)
    const parts = paths[i]!.split('/')
    let label = name
    for (let k = parts.length - 2; k >= 0; k--) {
      label = parts[k] + '/' + label
      if (!paths.some((p, j) => j !== i && (p === label || p.endsWith('/' + label)))) break
    }
    return clean(label)
  })
}

export function FileTabs({ paths, current, width, tall, onSelect, onClose, onHint }: TabProps) {
  const pointer = usePointer()
  const [hover, setHover] = useState<string>()
  const [offset, setOffset] = useState(0)
  const active = paths.indexOf(current)
  const icon = width >= 27
  const padding = (icon ? 4 : 1) + 3
  const labels = tabLabels(paths)
  const sizes = labels.map((name) => Math.min(28, Bun.stringWidth(name)) + padding)
  const overflow = sizes.reduce((n, s) => n + s, 0) > width
  const arrows = overflow && paths.length > 1
  const room = width - (arrows ? 6 : 0)
  let total = 0
  const tabs = paths.map((path, i) => {
    const size = Math.min(room, sizes[i]!)
    const left = total
    total += size
    return { path, left, right: total, size, label: labels[i]! }
  })
  const limit = Math.max(0, total - room)
  const x = clamp(offset, limit)
  const { left, right } = tabs[active]!
  function select(index: number) {
    const tab = tabs[index]!
    // A partly hidden active tab can be selected again without changing current.
    setOffset(Math.min(tab.left, limit, Math.max(x, tab.right - room)))
    onSelect(tab.path)
  }
  // Reveal the selection on navigation or resize, not on every refresh or wheel tick.
  useLayoutEffect(() => {
    setOffset((previous) => Math.min(left, limit, Math.max(previous, right - room)))
  }, [current, left, right, room, limit])
  const previous = tabs.findLastIndex((tab) => tab.left < x)
  const next = tabs.findIndex((tab) => tab.right > x + room)
  const arrow = (index: number, label: string) =>
    paths[index] ? (
      <TabButton label={label} tall={tall} onPress={() => select(index)} />
    ) : (
      <box width={3} />
    )
  return (
    <box
      height={tall ? 3 : 1}
      width={width}
      flexDirection="row"
      alignItems="center"
      onMouseScroll={(event) => {
        if (!pointer.scroll(event) || !event.scroll || !limit) return
        event.stopPropagation()
        const { direction } = event.scroll
        const step = direction === 'left' || direction === 'up' ? -3 : 3
        setHover(undefined)
        onHint('')
        setOffset((previous) => clamp(previous + step, limit))
      }}
    >
      {arrows && arrow(previous, '‹')}
      <box width={room} height={tall ? 3 : 1} overflow="hidden">
        {tabs
          .filter((tab) => tab.right > x && tab.left < x + room)
          .map(({ path, left, right, size, label }) => {
            const selected = path === current
            const bg = selected ? c.ui.selection : hover === path ? c.ui.buttonHover : c.ui.header
            const showIcon = left + 1 >= x && left + 3 <= x + room
            const showClose = right <= x + room && (left >= x || right - x >= 7)
            return (
              <box
                key={path}
                position="absolute"
                left={left - x}
                height={tall ? 3 : 1}
                width={size}
                flexDirection="row"
                alignItems="center"
                backgroundColor={bg}
                paddingLeft={1}
                onMouseDown={click(() => select(paths.indexOf(path)))}
                {...pointer.hover(
                  () => {
                    setHover(path)
                    onHint(clean(path))
                  },
                  () => {
                    setHover(undefined)
                    onHint('')
                  }
                )}
              >
                {icon && (
                  <box width={3} height={1}>
                    {showIcon && <Icon name={fileIcon(path)} background={bg} />}
                  </box>
                )}
                <text
                  width={size - padding}
                  height={1}
                  selectable={false}
                  fg={selected || hover === path ? c.ui.bright : c.ui.secondary}
                  attributes={selected ? Attr.BOLD : 0}
                >
                  {clip(label, size - padding, true)}
                </text>
                {showClose && <TabButton label="×" tall={tall} onPress={() => onClose(path)} />}
              </box>
            )
          })}
      </box>
      {arrows && arrow(next, '›')}
    </box>
  )
}
