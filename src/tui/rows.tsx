import { TextAttributes as Attr } from '@opentui/core'
import { useState } from 'react'
import { usePointer } from './pointer'
import { basename, dirname } from 'node:path'
import { changeTotals, fileStatus, type FileChange } from '../core/review'
import type { Entry } from '../core/tree'
import { clean } from '../core/diff'
import { palette as c } from '../theme/theme'
import { Icon, fileIcon } from './icons'
import { RowGap, click, type Action } from './controls'
import { clip } from './layout'

const bold = Attr.BOLD

function Counts({ file }: { file: Pick<FileChange, 'note' | 'plus' | 'minus'> }) {
  return file.note ? (
    <text fg={c.ui.secondary}>{file.note}</text>
  ) : (
    <text selectable={false}>
      <span fg={c.diff.added}>{'+' + file.plus}</span>
      <span fg={c.diff.removed}>{' −' + file.minus}</span>
    </text>
  )
}

export function Heading({
  projectName,
  count,
  showAll,
  branch,
  position,
  notice,
  width,
  onWorktrees,
  expanded,
  tall,
}: {
  projectName?: string
  count: number
  showAll: boolean
  branch: string
  position: string
  notice: string
  width: number
  onWorktrees?: Action
  expanded: boolean
  tall: boolean
}) {
  const pointer = usePointer()
  const [hovered, setHovered] = useState(false)
  const label = (showAll ? 'Files (' : 'Changes (') + count + ')'
  const project = clean(projectName ?? '')
  const caret = onWorktrees ? (expanded ? ' ▴' : ' ▾') : ''
  const fullLabel = width >= label.length + Math.min(18, Bun.stringWidth(project)) + 2 + caret.length
  const suffix = project ? (fullLabel ? '  ' + label : '  (' + count + ')') : ''
  const title = (project ? clip(project, width - suffix.length - caret.length, true) : label) + caret
  const room = width - Bun.stringWidth(title + suffix)
  const remaining = room - 2
  const range = position && remaining >= position.length ? position : ''
  const branchRoom = remaining - (range ? range.length + 3 : 0)
  const right = notice
    ? clip(notice, room - 1)
    : [range, branchRoom >= 6 ? clip(clean(branch), branchRoom, true) : ''].filter(Boolean).join('   ')
  return (
    <box width={width} height={tall ? 3 : 1} flexDirection="row" alignItems="center">
      <box
        height={tall ? 3 : 1}
        justifyContent="center"
        onMouseDown={onWorktrees && click(onWorktrees)}
        {...(onWorktrees && pointer.hover(() => setHovered(true), () => setHovered(false)))}
      >
        <text selectable={false} fg={expanded || hovered ? c.ui.accent : c.ui.bright} attributes={bold}>
          {title}
        </text>
      </box>
      {suffix && <text fg={c.ui.secondary}>{suffix}</text>}
      <box flexGrow={1} />
      {right && <text fg={notice ? c.ui.notice : c.ui.secondary}>{right}</text>}
    </box>
  )
}

export function Totals({ rows, room }: { rows: FileChange[]; room: number }) {
  const { plus, minus, approximate: approx } = changeTotals(rows)
  if (room < String(plus).length + String(minus).length + 3 + Number(approx)) return null
  return (
    <box flexDirection="row" height={1}>
      {approx && <text fg={c.ui.dim}>≈</text>}
      <Counts file={{ plus, minus }} />
    </box>
  )
}

type RowProps = {
  selected: boolean
  width: number
  height: number
  rowColor: string
  below: string
}

export function FolderRow({
  selected,
  entry,
  width,
  height,
  rowColor,
  below,
  onToggle,
}: RowProps & {
  entry: Extract<Entry, { kind: 'folder' }>
  onToggle: Action
}) {
  const pad = 2 + Math.min(entry.depth * 2, Math.floor(width / 4))
  const icon = entry.closed ? 'folder' : 'openFolder'
  const ignored = entry.ignored && !entry.changed
  const color = entry.changed ? c.folders.changed
    : ignored ? (selected ? c.ui.secondary : c.folders.ignored)
    : c.folders.unchanged
  return (
    <box height={height} flexShrink={0} paddingX={1} onMouseDown={click(onToggle)}>
      <box height={1} flexDirection="row" paddingLeft={pad - 1} backgroundColor={rowColor}>
        <Icon
          background={rowColor}
          ignored={ignored}
          name={entry.changed && c.folders.showDot ? icon + ':changed' : icon}
        />
        <box width={1} />
        <text
          fg={color}
          attributes={c.folders.bold && !ignored ? bold : 0}
          selectable={false}
        >
          {clip(clean(entry.label), width - pad - 4, true)}
        </text>
      </box>
      {height === 2 && <RowGap width={width - 2} above={rowColor} below={below} />}
    </box>
  )
}

export function FileRow({
  selected,
  file: f,
  depth,
  width,
  height,
  rowColor,
  below,
  onOpen,
  nameColumn,
  plusWidth,
  minusWidth,
}: RowProps & {
  file: FileChange
  depth?: number
  onOpen: Action
  nameColumn: number
  plusWidth: number
  minusWidth: number
}) {
  const sameFolder = f.old && depth !== undefined && dirname(f.old) === dirname(f.path)
  const folder = clean(
    f.old
      ? sameFolder
        ? basename(f.old)
        : f.old
      : depth !== undefined || dirname(f.path) === '.'
      ? ''
      : dirname(f.path)
  )
  const status = fileStatus(f)
  const unchanged = status === 'unchanged'
  const statWidth = unchanged ? 0 : Math.max(plusWidth + minusWidth + 3, Bun.stringWidth(f.note || ''))
  const available = width - 8 - statWidth
  const indent = Math.min((depth ?? 0) * 2, Math.floor(width / 4), Math.max(0, available - 8))
  const room = Math.max(1, available - indent)
  const name = clip(clean(basename(f.path)), room, true)
  const actual = Bun.stringWidth(name)
  const column = f.old ? actual : Math.max(actual, Math.min(nameColumn, room - 7))
  const remaining = room - column - 1
  const path =
    remaining >= 4 && f.old
      ? ' ← ' + clip(folder, remaining - 2, true)
      : remaining >= 4 && folder
      ? ' '.repeat(column - actual + 1) + clip(folder, remaining, true)
      : ''
  const deleted = status === 'deleted'
  const color =
    status === 'other' ? c.ui.text
      : f.state === 'ignored' ? (selected ? c.ui.secondary : c.files.ignored)
      : unchanged && selected ? c.files.selectedUnchanged
      : c.files[status]
  return (
    <box height={height} paddingX={1} onMouseDown={click(onOpen)}>
      <box flexDirection="row" height={1} paddingRight={1} backgroundColor={rowColor}>
        <box width={1 + indent} />
        <Icon background={rowColor} name={fileIcon(f.path)} ignored={f.state === 'ignored'} />
        <box width={1} />
        <text
          fg={color}
          selectable={false}
          attributes={deleted && c.files.strikethroughDeleted ? Attr.STRIKETHROUGH : 0}
        >
          {name}
        </text>
        {!!path && (
          <text fg={f.state === 'ignored' && !selected ? c.files.ignored : c.ui.dim} selectable={false}>
            {path}
          </text>
        )}
        <box flexGrow={1} />
        {unchanged ? null : f.note ? (
          <text fg={c.ui.dim}>{f.note}</text>
        ) : (
          <text selectable={false}>
            <span fg={f.plus ? c.diff.added : c.ui.dim}>{('+' + f.plus).padStart(plusWidth + 1)}</span>
            <span fg={f.minus ? c.diff.removed : c.ui.dim}>
              {('−' + f.minus).padStart(minusWidth + 2)}
            </span>
          </text>
        )}
      </box>
      {height === 2 && <RowGap width={width - 2} above={rowColor} below={below} />}
    </box>
  )
}
