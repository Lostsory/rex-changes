import type { MouseEvent } from '@opentui/core'
import { useKeyboard, useRenderer, useTerminalDimensions } from '@opentui/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { basename } from 'node:path'
import {
  readState,
  readPreview,
  type FileChange,
  type PreviewMode,
  type ReviewSource,
} from '../core/review'
import { clean } from '../core/diff'
import { palette as c, themeIssues } from '../theme/theme'
import { clamp, clip } from './layout'
import { Heading, Totals, FileRow, FolderRow } from './rows'
import { PreviewHeader, PreviewLine, PreviewModes, PreviewScrollbar, PreviewTitle } from './preview'
import { Button, HeaderButton, RowGap, click } from './controls'
import { ShortcutMenu, shortcutLayout, MenuOptions, useMenuEdges } from './menus'
import { GraphicIcons, useGraphicIcons } from './icons'
import { changeRows } from '../core/tree'

const filters = ['All files', 'Changed'] as const
type Filter = (typeof filters)[number]

function scrollWheel(move: (n: number) => void) {
  return (e: MouseEvent) => {
    if (!e.scroll) return
    const { direction, delta } = e.scroll
    if (direction === 'up' || direction === 'down')
      move((direction === 'up' ? -1 : 1) * Math.max(1, delta) * 3)
  }
}

type PanelProps = {
  source: ReviewSource
  initialPath?: string
  previewPreference?: { load(): PreviewMode; save(mode: PreviewMode): boolean }
  onClose: () => void
}

export function Panel({ source, initialPath, previewPreference, onClose }: PanelProps) {
  const { width: w, height: h } = useTerminalDimensions()
  const renderer = useRenderer()
  const graphics = useGraphicIcons()
  const [tree, setTree] = useState(() => readState(source))
  const [filter, setFilter] = useState<Filter>('All files')
  const [treeView, setTreeView] = useState(true)
  const [folded, setFolded] = useState(() => new Set<string>())
  const [folderFocus, focusFolder] = useState<string | undefined>(
    initialPath ? undefined : source.launchPath
  )
  const [viewHint, setViewHint] = useState(false)
  const [hoverPath, setHoverPath] = useState<string>()
  const [path, select] = useState(initialPath)
  const [top, setTop] = useState(0)
  const [mode, setMode] = useState<'list' | 'peek' | 'full'>('list')
  const [previewMode, setPreviewMode] = useState<PreviewMode>(() => previewPreference?.load() ?? 'diff')
  const [context, setContext] = useState(3)
  const anchor = useRef<number | undefined>(undefined)
  const [menu, setMenu] = useState<'filter' | 'keys'>()
  const [filterFocus, focusFilter] = useState<Filter>()
  const [notice, say] = useState(themeIssues.length ? 'Check theme.json' : '')
  const [scroll, setScroll] = useState(0)
  const [pan, setPan] = useState(0)
  const refresh = () => setTree(readState(source))
  useEffect(() => source.subscribe?.(refresh), [source])
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => say(''), 2400)
    return () => clearTimeout(timeout)
  }, [notice])

  const { rows, allFiles, branch, error } = tree
  const showAll = filter === 'All files'
  const files = showAll ? allFiles : rows
  const launchPath = source.launchPath
  const entries = useMemo(
    () =>
      changeRows(files, treeView, folded, {
        projectName: source.projectName,
        launchPath: showAll ? launchPath : undefined,
      }),
    [files, treeView, folded, source.projectName, showAll, launchPath]
  )
  const file =
    files.find((f) => f.path === path) ??
    (launchPath ? files.find((f) => f.path.startsWith(launchPath)) : undefined) ??
    files[0]
  const folderIndex = folderFocus !== undefined ? entries.findIndex((e) => e.path === folderFocus) : -1
  const index =
    folderIndex >= 0
      ? folderIndex
      : Math.max(
          0,
          entries.findIndex(
            (e) =>
              e.path === file?.path || (e.kind === 'folder' && e.closed && file?.path.startsWith(e.path))
          )
        )
  const cursor = entries[index]
  const count = entries.length
  useEffect(() => {
    if (folderIndex < 0) focusFolder(undefined)
  }, [folderIndex])
  useEffect(() => {
    if (!file) setMode('list')
    if (file?.path !== path) {
      select(file?.path)
      setScroll(0)
      setPan(0)
    }
  }, [file, path])

  const detail = !!file && (mode === 'full' || (mode === 'peek' && h < 16))
  const split = mode === 'peek' && !!file && !detail
  const tiny = h < 12
  const roomy = h >= 24
  const tallPreview = h >= 28
  const titleHeight = tallPreview ? 3 : 1
  const detailGap = detail && tallPreview && file.state === 'changed'
  const headH = detail ? titleHeight + 1 + Number(detailGap) : roomy ? 6 : tiny ? 2 : 3
  const helpOpen = !detail && !tiny && menu === 'keys'
  const help = shortcutLayout(w, h)
  const helpEdges = useMenuEdges(graphics && !tiny && w >= 28, help.width, renderer.resolution, w, h)
  const filterOpen = !detail && menu === 'filter'
  const filterTop = headH - (tiny ? 0 : 1)
  const filterBorder = h - filterTop >= filters.length + 2
  const spaced = h - filterTop >= filters.length * 2 + 1
  const filterHeight = filters.length + (filterBorder ? 2 : 0) + (spaced ? filters.length - 1 : 0)
  // All files has both the longest label and the largest count.
  const filterWidth = Math.max(15, filters[0].length + String(allFiles.length).length + 5)
  const edges = useMenuEdges(graphics && filterBorder, filterWidth, renderer.resolution, w, h)
  const space = Math.max(1, h - headH)
  const splitLimit = Math.max(4, Math.round(space * 0.55))
  const stride =
    h >= 40 && count * 2 <= h - 6 && (!treeView || !split || count * 2 <= splitLimit) ? 2 : 1
  const listH = detail ? 0 : split ? Math.min(splitLimit, Math.max(4, count * stride + 1)) : space
  const capacity = Math.max(1, Math.floor(listH / stride))
  const pinned = entries[0]?.path === '' && capacity > 1 ? 1 : 0
  const start = clamp(Math.max(index - capacity + 1, Math.min(top, index - pinned)), count - capacity)
  const displayed = entries.slice(start, start + capacity)
  if (pinned && start > 0) displayed[0] = entries[0]!
  const colors = displayed.map((entry) =>
    entry === cursor ? c.ui.selection : entry.path === hoverPath ? c.ui.hover : c.ui.background
  )
  useEffect(() => {
    if (!detail && top !== start) setTop(start)
  }, [start, top, detail])
  const showDiff = detail || split
  const showModes = showDiff && file?.state === 'changed'
  const activeMode = showModes ? previewMode : 'file'
  const inset = split && h >= 20 ? 1 : 0
  const previewH = Math.max(1, space - listH - (split ? titleHeight + inset + Number(showModes) : 0))
  const previewY = headH + listH + (tallPreview ? 1 : 0)
  const coveredTitle =
    (helpOpen && previewY < help.top + help.height) ||
    (filterOpen && previewY < filterTop + filterHeight)
  const columns = useMemo(() => {
    let nameColumn = 0,
      plusWidth = 1,
      minusWidth = 1
    for (const f of files) {
      nameColumn = Math.max(nameColumn, Bun.stringWidth(clean(basename(f.path))))
      plusWidth = Math.max(plusWidth, String(f.plus ?? 0).length)
      minusWidth = Math.max(minusWidth, String(f.minus ?? 0).length)
    }
    return {
      nameColumn: w >= 48 ? Math.min(nameColumn + 1, Math.floor(w * 0.39)) : 0,
      plusWidth,
      minusWidth,
    }
  }, [files, w])
  const lines = useMemo(
    () => (showDiff && file ? readPreview(source, file, activeMode, context) : []),
    [source, file, showDiff, activeMode, context]
  )
  const offset = clamp(scroll, lines.length - previewH)
  const visible = lines.slice(offset, offset + previewH)
  const scrollable = lines.length > previewH
  const previewWidth = scrollable ? w - 2 : w
  const range = scrollable ? offset + 1 + '–' + (offset + visible.length) + ' / ' + lines.length : ''
  useLayoutEffect(() => {
    const target = anchor.current
    anchor.current = undefined
    if (target !== undefined) {
      const match = lines.findIndex((line) => line.after !== undefined && line.after >= target)
      setScroll(clamp(match < 0 ? lines.length : match, lines.length - previewH))
    } else if (scroll !== offset) setScroll(offset)
  }, [lines, offset, scroll, previewH])
  // Reserve space for both revisions across the entire preview, even for sparse hunks.
  const lineDigits = useMemo(() => {
    let maxLine = 0
    for (const line of lines) maxLine = Math.max(maxLine, line.before ?? 0, line.after ?? 0)
    return String(maxLine).length
  }, [lines])
  const digits = Math.max(w >= 48 ? 2 : 1, lineDigits)

  function cancel() {
    setMenu(undefined)
    focusFilter(undefined)
    say('')
  }
  function changePreview(next: PreviewMode, padding: number) {
    const n = clamp(padding, 99)
    if (next === previewMode && n === context) return
    cancel()
    // Keep the same worktree line in view when the number of displayed rows changes.
    anchor.current = offset ? visible.find((line) => line.after !== undefined)?.after : undefined
    if (next !== previewMode) {
      setPreviewMode(next)
      if (previewPreference?.save(next) === false) say('Preview mode not saved')
    }
    setContext(n)
  }
  function pick(f: FileChange, next?: 'peek' | 'full') {
    cancel()
    focusFolder(undefined)
    select(f.path)
    if (next !== 'full' || f.path !== path) {
      setScroll(0)
      setPan(0)
    }
    if (next) setMode(next)
  }
  function switchView() {
    cancel()
    focusFolder(undefined)
    setTop(0)
    if (!treeView && file) {
      setFolded(new Set([...folded].filter((folder) => !file.path.startsWith(folder))))
    }
    setTreeView(!treeView)
  }
  function toggleFolder(folder: string) {
    cancel()
    const next = new Set(folded)
    const opening = next.delete(folder)
    if (!opening) next.add(folder)
    setFolded(next)
    focusFolder(opening && file?.path.startsWith(folder) ? undefined : folder)
  }
  function switchFilter(next: Filter) {
    cancel()
    if (filter === next) return
    focusFolder(undefined)
    setFilter(next)
    setTop(0)
    if (next === 'All files' || file?.state === 'changed') return
    setScroll(0)
    setPan(0)
    select(rows[0]?.path)
    setMode('list')
  }
  function moveList(n: number, wheel = false) {
    cancel()
    if (!count) return
    const dest = entries[clamp(index + n, count - 1)]!
    if (wheel && count > capacity) setTop(clamp(start + n, count - capacity))
    if (dest.kind === 'folder') focusFolder(dest.path)
    else pick(dest.file)
  }
  function moveDiff(amount: number) {
    cancel()
    setScroll((value) => clamp(value + amount, lines.length - previewH))
  }
  function back() {
    cancel()
    if (mode === 'full' && h >= 16) return setMode('peek')
    setMode('list')
    setScroll(0)
    setPan(0)
  }
  useKeyboard((k) => {
    const key = k.name
    if (key === 'q' || (k.ctrl && key === 'c')) {
      onClose()
      return
    }
    if (k.ctrl || k.meta) return
    if (key === 'escape' || key === 'backspace') return menu ? cancel() : back()
    if (showModes && !menu) {
      if (key === '1') return changePreview('file', context)
      if (key === '2') return changePreview('diff', context)
      if (key === '3') return changePreview('full', context)
      if (activeMode === 'diff' && k.sequence === '[') return changePreview('diff', context - 1)
      if (activeMode === 'diff' && k.sequence === ']') return changePreview('diff', context + 1)
    }
    if (filterOpen && key !== 'tab') {
      if (key === 'return' || key === 'space') {
        if (!k.repeated) switchFilter(filterFocus ?? filter)
        return
      }
      const delta = key === 'left' || key === 'up' ? -1 : key === 'right' || key === 'down' ? 1 : 0
      if (delta) {
        const i = filters.indexOf(filterFocus ?? filter)
        focusFilter(filters[(i + delta + filters.length) % filters.length])
      }
      return
    }
    if (k.sequence === '?' && !detail && !tiny) return setMenu(menu === 'keys' ? undefined : 'keys')
    if ((key === 'tab' || key === 'f') && !detail && !k.repeated)
      return switchFilter(showAll ? 'Changed' : 'All files')
    if (key === 'r') return refresh()
    if (key === 'v' && !detail && !k.repeated) return switchView()
    if (!detail && cursor?.kind === 'folder' && (key === 'space' || key === 'return')) {
      if (!k.repeated) toggleFolder(cursor.path)
      return
    }
    if (key === 'space' && file && !k.repeated) return showDiff ? back() : pick(file, 'peek')
    if (key === 'return' && file) return detail ? back() : pick(file, 'full')
    const step = detail ? moveDiff : moveList
    if (key === 'j' || key === 'down') step(1)
    if (key === 'k' || key === 'up') step(-1)
    if (key === 'pagedown') scrollable ? moveDiff(previewH) : step(capacity - pinned)
    if (key === 'pageup') scrollable ? moveDiff(-previewH) : step(pinned - capacity)
    if (key === 'home' || (key === 'g' && !k.shift)) step(-Infinity)
    if (key === 'end' || (key === 'g' && k.shift)) step(Infinity)
    if (showDiff && key === 'right') setPan((v) => v + 8)
    if (showDiff && key === 'left') setPan((v) => Math.max(0, v - 8))
  })

  if (w < 28 || h < 7) return <text fg={c.ui.notice}>{clip(' Resize to 28 × 7 · q quit', w)}</text>
  const filterLabel = showAll && w < 38 ? 'All' : filter
  const viewLabel =
    (split ? 'Hide' : 'View') +
    (w >= 40 ? (file?.state === 'clean' || previewMode === 'file' ? ' File' : ' Diff') : '')
  const toolbarGap = w >= 52 ? 3 : 1
  const room = w - filterLabel.length - viewLabel.length - 13 - toolbarGap
  const options = filterOpen
    ? filters.map((value) => ({
        value,
        count: value === 'All files' ? allFiles.length : rows.length,
      }))
    : []
  const headerActions = (
    <GraphicIcons.Provider value={graphics}>
      <HeaderButton
        name="refresh"
        tall={detail ? tallPreview : roomy}
        onPress={() => {
          refresh()
          say('Refreshed')
        }}
      />
      {!detail && !tiny && (
        <HeaderButton
          name="help"
          tall={roomy}
          active={helpOpen}
          onPress={() => {
            cancel()
            setMenu(helpOpen ? undefined : 'keys')
          }}
        />
      )}
    </GraphicIcons.Provider>
  )
  const position = detail
    ? range || offset + 1 + ' / ' + lines.length
    : count > capacity
    ? start + 1 + '–' + (start + capacity - pinned) + ' / ' + (count - pinned)
    : ''
  const hint = viewHint ? (treeView ? 'List view · v' : 'Tree view · v') : ''
  const modeBar = showModes && (
    <PreviewModes mode={activeMode} context={context} width={w - 2} onChange={changePreview} />
  )
  const modeWidth = showModes ? (activeMode === 'diff' && w >= 42 ? 39 : 23) : 4
  const showPosition = !notice && w >= modeWidth + position.length + 4
  return (
    <box width={w} height={h} backgroundColor={c.ui.background} flexDirection="column">
      {detail ? (
        <>
          <box
            height={titleHeight}
            flexDirection="row"
            alignItems="center"
            backgroundColor={c.ui.header}
            paddingX={1}
          >
            <Button label=" ‹ Changes " onPress={back} tint={c.ui.accent} />
            <box width={1} />
            <PreviewTitle
              path={source.projectName ? source.projectName + '/' + file.path : file.path}
              width={w - 18}
            />
            {headerActions}
          </box>
          <box height={1} flexDirection="row" paddingLeft={1} alignItems="center">
            {notice ? (
              <text fg={c.ui.notice}>{clip(notice, w - 2)}</text>
            ) : (
              modeBar || <text fg={c.ui.secondary}>File</text>
            )}
            <box flexGrow={1} />
            {!notice && showModes && activeMode !== 'file' && (
              <Totals rows={[file]} room={w - modeWidth - (showPosition ? position.length : 0) - 6} />
            )}
            {showPosition && <text fg={c.ui.secondary}>{'  ' + position + ' '}</text>}
          </box>
          {detailGap && <box height={1} />}
        </>
      ) : (
        <>
          <box
            height={roomy ? 3 : 1}
            flexDirection="row"
            alignItems="center"
            paddingLeft={w < 34 ? 1 : 2}
            paddingRight={1}
            backgroundColor={c.ui.header}
          >
            <Heading
              projectName={source.projectName}
              count={showAll ? allFiles.length : rows.length}
              showAll={showAll}
              branch={branch}
              position={position}
              notice={notice || hint}
              width={w - (w < 34 ? 2 : 3) - (tiny ? 4 : 8)}
            />
            {headerActions}
          </box>
          {roomy && <box height={1} />}
          <box height={1} flexDirection="row" paddingX={1}>
            <Button
              label={' ' + filterLabel + (menu === 'filter' ? ' ▴ ' : ' ▾ ')}
              tint={c.ui.text}
              onPress={() => {
                cancel()
                setHoverPath(undefined)
                setMenu(menu === 'filter' ? undefined : 'filter')
              }}
            />
            <box width={toolbarGap} />
            <Totals rows={rows} room={room} />
            <box flexGrow={1} />
            {file && (
              <Button
                label={' ' + viewLabel + ' '}
                tint={c.ui.secondary}
                onPress={() => (split ? back() : pick(file, 'peek'))}
              />
            )}
            <Button
              label={treeView ? '  \uf03a  ' : '  \uf0e8  '}
              onPress={switchView}
              onHover={setViewHint}
            />
          </box>
          {!tiny && (
            <box height={1} paddingX={1}>
              <RowGap width={w - 2} below={stride === 2 ? colors[0] : c.ui.background} />
            </box>
          )}
        </>
      )}
      {!detail && (
        <box height={listH} overflow="hidden" onMouseScroll={scrollWheel((n) => moveList(n, true))}>
          {displayed.map((entry, i) => {
            // Kitty draws images separately from terminal text. Keep the
            // covered rows in place but don't send images through the popup.
            const y = headH + i * stride
            const iconRight = 4 + Math.min(treeView ? entry.depth * 2 : 0, Math.floor(w / 4))
            const covered =
              (filterOpen && y < filterTop + filterHeight) ||
              (helpOpen && y < help.top + help.height && iconRight > w - help.width - 1)
            const row = {
              width: w,
              height: stride,
              rowColor: colors[i]!,
              below: colors[i + 1] ?? c.ui.background,
            }
            return (
              <box
                key={entry.path}
                height={stride}
                flexShrink={0}
                onMouseOver={() => setHoverPath(entry.path)}
                onMouseOut={() => setHoverPath(undefined)}
              >
                <GraphicIcons.Provider value={graphics && !covered}>
                  {entry.kind === 'folder' ? (
                    <FolderRow {...row} entry={entry} onToggle={() => toggleFolder(entry.path)} />
                  ) : (
                    <FileRow
                      {...row}
                      file={entry.file}
                      selected={entry === cursor}
                      depth={treeView ? entry.depth : undefined}
                      {...columns}
                      onOpen={() => pick(entry.file, 'peek')}
                    />
                  )}
                </GraphicIcons.Provider>
              </box>
            )
          })}
          {!files.length && (error || !treeView || !folded.has('')) && (
            <box flexGrow={1} justifyContent="center" alignItems="center">
              <text fg={error ? c.ui.error : c.ui.secondary}>
                {clip(error || (showAll ? 'No files' : '✓  Working tree clean'), w - 2)}
              </text>
            </box>
          )}
        </box>
      )}
      {split && (
        <GraphicIcons.Provider value={graphics && !coveredTitle}>
          <PreviewHeader
            path={file.path}
            range={range}
            width={w}
            tall={tallPreview}
            onExpand={() => pick(file, 'full')}
            onClose={back}
          />
          {showModes && (
            <box height={1} paddingLeft={1}>
              {modeBar}
            </box>
          )}
          {inset > 0 && <box height={inset} />}
        </GraphicIcons.Provider>
      )}

      {showDiff && (
        <box
          height={previewH}
          flexDirection="row"
          overflow="hidden"
          onMouseScroll={scrollWheel(moveDiff)}
        >
          <box width={previewWidth} height={previewH}>
            {visible.map((line, i) => (
              <PreviewLine
                plain={activeMode === 'file'}
                key={offset + i}
                line={line}
                width={previewWidth}
                pan={pan}
                digits={digits}
              />
            ))}
          </box>
          {scrollable && (
            <PreviewScrollbar
              height={previewH}
              total={lines.length}
              offset={offset}
              onSeek={setScroll}
            />
          )}
        </box>
      )}
      {(filterOpen || helpOpen) && (
        <box
          position="absolute"
          top={0}
          left={0}
          width={w}
          height={h}
          zIndex={10}
          onMouseDown={click(cancel)}
        >
          {helpOpen ? (
            <ShortcutMenu layout={help} edges={helpEdges} onClose={cancel} />
          ) : (
            <box
              key={!filterBorder ? 'plain' : edges ? 'image' : 'text'}
              position="absolute"
              top={filterTop}
              left={1}
              width={filterWidth}
              height={filterHeight}
              flexDirection="column"
              {...(edges || !filterBorder
                ? {}
                : { border: true, borderStyle: 'rounded' as const, borderColor: c.popup.border })}
              backgroundColor={c.popup.background}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <box paddingX={filterBorder ? 0 : 1}>
                <MenuOptions
                  options={options}
                  selected={filterFocus ?? filter}
                  width={filterWidth - 2}
                  spaced={spaced}
                  edges={edges}
                  onSelect={switchFilter}
                />
              </box>
            </box>
          )}
        </box>
      )}
    </box>
  )
}
