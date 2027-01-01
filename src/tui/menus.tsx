import { TextAttributes as Attr } from '@opentui/core'
import { useEffect, useState } from 'react'
import { usePointer } from './pointer'
import { palette as c } from '../theme/theme'
import { Button, RowGap, click, type Action } from './controls'

const bold = Attr.BOLD
export function MenuOptions<T extends string>({
  options,
  selected,
  width,
  spaced,
  edges,
  onSelect,
}: {
  options: { value: T; count: number }[]
  selected: T
  width: number
  spaced: boolean
  edges?: MenuEdges
  onSelect: (value: T) => void
}) {
  const pointer = usePointer()
  const [hovered, setHovered] = useState<T>()
  const colors = options.map(({ value }) =>
    value === selected ? c.popup.active : value === hovered ? c.ui.buttonHover : c.popup.background
  )
  // Adjacent options share a terminal row. Paint half for each background.
  return options.map(({ value, count }, i) => {
    const active = value === selected
    const bg = colors[i]!
    const before = spaced && i > 0
    const edge = edges?.[spaced ? bg : c.popup.background]
    const top = i === 0 && edge?.[0]
    const bottom = i === options.length - 1 && edge?.[1]
    return (
      <box
        key={value}
        height={1 + Number(before) + Number(!!top) + Number(!!bottom)}
        onMouseDown={click(() => onSelect(value))}
        {...pointer.hover(
          () => setHovered(value),
          () => setHovered(undefined)
        )}
      >
        {top && <image source={top} width={width + 2} height={1} fit="fill" protocol="kitty" />}
        <box paddingX={edges ? 1 : 0}>
          {before && <RowGap width={width} above={colors[i - 1] ?? c.popup.background} below={bg} />}
          <box height={1} flexDirection="row" justifyContent="space-between" backgroundColor={bg}>
            <text
              selectable={false}
              fg={active ? c.ui.accent : value === hovered ? c.ui.bright : c.ui.text}
              attributes={active ? bold : 0}
            >
              {' ' + value}
            </text>
            <text selectable={false} fg={active ? c.ui.accent : c.ui.secondary}>
              {count + ' '}
            </text>
          </box>
        </box>
        {bottom && <image source={bottom} width={width + 2} height={1} fit="fill" protocol="kitty" />}
      </box>
    )
  })
}

// Draw the outer margin and the half-row highlight in the same terminal row.
export async function menuEdges(columns: number, cellWidth: number, cellHeight: number, color: string) {
  const { default: sharp } = await import('./raster')
  const width = columns * cellWidth
  const svg =
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${cellHeight}">
    <rect width="100%" height="100%" fill="${c.ui.background}"/>
    <rect width="100%" height="200%" rx="${cellWidth * 0.7}" fill="${c.popup.background}"/>
    <rect x="${cellWidth}" y="${cellWidth}" width="${
      width - 2 * cellWidth
    }" height="100%" fill="${color}"/>
  </svg>`)
  return Promise.all([sharp(svg).png().toBuffer(), sharp(svg).flip().png().toBuffer()])
}

type MenuEdges = Record<string, Awaited<ReturnType<typeof menuEdges>>>

const shortcuts = [
  ['Navigate', '↑ ↓'],
  ['Expand preview', 'Enter'],
  ['Toggle preview', 'Space'],
  ['Back', 'Esc'],
  ['Preview mode', '1 2 3 4'],
  ['Context lines', '[ ]'],
  ['Switch tabs', '{ }'],
  ['Close tab', 'W'],
  ['Context menu', 'M'],
  ['Copy selection', 'C'],
  ['Copy location', '⌥⌘C'],
  ['Find in preview', '⌘F · /'],
  ['Switch worktree', 'T'],
  ['All / changed', 'F · Tab'],
  ['Tree / list', 'V'],
  ['Refresh', 'R'],
  ['Quit', 'Q'],
] as const

export function shortcutLayout(w: number, h: number) {
  const top = h >= 24 ? 3 : 1
  const width = Math.min(32, w - 2)
  const available = h - top
  const items = shortcuts.filter(([label]) => {
    if (label === 'Preview mode' || label === 'Context lines') return available >= shortcuts.length + 2
    if (label === 'Switch tabs' || label === 'Close tab' || label === 'Context menu')
      return available >= shortcuts.length
    if (label === 'Copy selection' || label === 'Copy location' || label === 'Find in preview')
      return available >= shortcuts.length - 2
    return true
  })
  const minimum = items.length + 2
  const title = available > minimum
  const grouped = available >= minimum + 4
  const spacious = available >= minimum + 1 + items.length
  const height = minimum + Number(title) + (spacious ? items.length : grouped ? 3 : 0)
  return { top, width, height, title, grouped, spacious, items }
}

export function ShortcutMenu({
  layout,
  edges,
  onClose,
}: {
  layout: ReturnType<typeof shortcutLayout>
  edges?: MenuEdges
  onClose: Action
}) {
  const { top, width, height, title, grouped, spacious, items } = layout
  const caps = edges?.[c.popup.background]
  const rule = (
    <text height={1} selectable={false} fg={c.popup.border}>
      {'─'.repeat(width - 4)}
    </text>
  )
  return (
    <box
      position="absolute"
      top={top}
      right={1}
      width={width}
      height={height}
      backgroundColor={c.popup.background}
      onMouseDown={(e) => e.stopPropagation()}
      {...(caps ? {} : { border: true, borderStyle: 'rounded' as const, borderColor: c.popup.border })}
    >
      {caps && <image source={caps[0]} width={width} height={1} fit="fill" protocol="kitty" />}
      <box paddingX={caps ? 2 : 1}>
        {title && (
          <box height={1} flexDirection="row" justifyContent="space-between">
            <text fg={c.ui.bright} attributes={bold}>
              Keyboard shortcuts
            </text>
            <Button label=" × " onPress={onClose} />
          </box>
        )}
        {grouped && rule}
        {items.map(([label, key], i) => (
          <box key={key}>
            {grouped && (label === 'Switch tabs' || label === 'Switch worktree') ? rule : spacious && i > 0 ? <box height={1} /> : null}
            <box height={1} flexDirection="row" justifyContent="space-between">
              <text fg={c.ui.text}>{label}</text>
              <text selectable={false} bg={c.popup.active} fg={c.popup.keyText}>
                {' ' + key + ' '}
              </text>
            </box>
          </box>
        ))}
      </box>
      {caps && <image source={caps[1]} width={width} height={1} fit="fill" protocol="kitty" />}
    </box>
  )
}

export function useMenuEdges(
  graphics: boolean,
  columns: number,
  resolution: { width: number; height: number } | null,
  w: number,
  h: number
) {
  const [edges, setEdges] = useState<MenuEdges>()
  const cellWidth = resolution?.width && w ? Math.round(resolution.width / w) || 20 : 20
  const cellHeight = resolution?.height && h ? Math.round(resolution.height / h) || 40 : 40
  useEffect(() => {
    if (!graphics) return
    let active = true
    Promise.all(
      [c.popup.background, c.popup.active, c.ui.buttonHover].map(
        async (color) => [color, await menuEdges(columns, cellWidth, cellHeight, color)] as const
      )
    )
      .then((data) => {
        if (active) setEdges(Object.fromEntries(data))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [graphics, columns, cellWidth, cellHeight])
  return graphics ? edges : undefined
}
