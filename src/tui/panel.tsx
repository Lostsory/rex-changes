import type { BoxRenderable, MouseEvent } from '@opentui/core'
import { useBlur, useFocus, useKeyboard, useRenderer, useTerminalDimensions } from '@opentui/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { basename, resolve } from 'node:path'
import {
  readState,
  readPreview,
  type FileChange,
  type PreviewMode,
  type ReviewSource,
  type ReviewState,
  type WorkingTree,
  type Worktree,
} from '../core/review'
import { clean } from '../core/diff'
import { resolveMarkdownLink, headingSlug } from '../core/markdownLink'
import { palette as c, themeIssues } from '../theme/theme'
import { clamp, clip, minColumnsWidth, minPaneWidth, splitGeometry, type SplitLayout } from './layout'
import { Heading, Totals, FileRow, FolderRow } from './rows'
import {
  PreviewLine,
  PreviewModes,
  previewTabs,
  type DisplayMode,
  PreviewDivider,
  PreviewTitle,
} from './preview'
import { FileTabs, tabActions, useFileTabs } from './fileTabs'
import { ContextMenu, contextLayout, type MenuTarget } from './contextMenu'
import { markdownRows, MarkdownLine } from './markdown'
import { imageKind, ImagePreview, previewBounds, useImagePreview } from './imagePreview'
import { Button, HeaderButton, RowGap, Scrollbar, click } from './controls'
import { ShortcutMenu, shortcutLayout, MenuOptions, useMenuEdges } from './menus'
import { WorktreeMenu, worktreeLayout } from './worktrees'
import { GraphicIcons, useGraphicIcons } from './icons'
import { PointerContext, usePanelPointer, usePointer } from './pointer'
import { usePreviewFind } from './find'
import { useSyntax } from './syntax'
import { previewLocation, previewSelection } from './selection'
import { changeRows } from '../core/tree'

const filters = ['All files', 'Changed'] as const
type Filter = (typeof filters)[number]

function isMarkdown(file?: FileChange) {
  return !!file && /\.(md|markdown)$/i.test(file.path) && file.code !== 'D' && file.note !== 'binary'
}

type PanelProps = {
  source: ReviewSource
  onWorktreeChange?: (path: string) => void
  copyText?: (text: string) => Promise<'copied' | 'sent' | 'failed'>
  openWebLink?: (url: string) => Promise<boolean>
  revealInFinder?: (path: string) => Promise<boolean>
  initialPath?: string
  previewPreference?: {
    loadLayout?(): SplitLayout
    saveLayout?(layout: SplitLayout): boolean
    loadRatio?(layout: SplitLayout): number | undefined
    saveRatio?(layout: SplitLayout, ratio: number): boolean
    load(): PreviewMode
    save(mode: PreviewMode): boolean
    loadMarkdown?(): DisplayMode | undefined
    saveMarkdown?(mode: DisplayMode): boolean
  }
  onClose: () => void
}

type Checkout = {
  source: ReviewSource
  tree: WorkingTree
  filter: Filter
  treeView: boolean
  layout: SplitLayout
  ratios: Record<SplitLayout, number>
}

export function Panel(props: PanelProps) {
  const pointer = usePanelPointer()
  const [checkout, setCheckout] = useState<Checkout>()
  const source = checkout?.source ?? props.source
  return (
    <PointerContext.Provider value={pointer}>
      <PanelContent
        {...props}
        key={source.worktrees?.current}
        source={source}
        initialPath={checkout ? undefined : props.initialPath}
        checkout={checkout}
        onSwitch={setCheckout}
      />
    </PointerContext.Provider>
  )
}

function PanelContent({
  source,
  initialPath,
  previewPreference,
  onClose,
  openWebLink,
  revealInFinder,
  copyText,
  checkout,
  onSwitch,
  onWorktreeChange,
}: PanelProps & { checkout?: Checkout; onSwitch: (next: Checkout) => void }) {
  const { width: w, height: h } = useTerminalDimensions()
  const pointer = usePointer()
  function scrollWheel(move: (n: number) => void, horizontal?: (n: number) => void) {
    return (e: MouseEvent) => {
      if (!pointer.scroll(e) || !e.scroll) return
      const { direction } = e.scroll
      if (direction === 'left' || direction === 'right') horizontal?.(direction === 'left' ? -3 : 3)
      else if (horizontal && e.modifiers.shift) horizontal(direction === 'up' ? -3 : 3)
      else move(direction === 'up' ? -1 : 1)
    }
  }
  const tiny = h < 12
  const roomy = h >= 24
  const listHeader = roomy ? 6 : tiny ? 2 : 3
  // Keep row hit targets stationary when the tree grows beyond the viewport.
  const stride = h >= 40 ? 2 : 1
  const renderer = useRenderer()
  const { graphics, redrawIcons } = useGraphicIcons()
  const [tree, setTree] = useState<ReturnType<typeof readState>>(() => checkout?.tree ?? readState(source))
  const [filter, setFilter] = useState<Filter>(checkout?.filter ?? 'All files')
  const [treeView, setTreeView] = useState(checkout?.treeView ?? true)
  const [folded, setFolded] = useState(() => {
    const closed = new Set<string>()
    if (tree.allFiles.length * stride <= h - listHeader) return closed
    // Fold only visible path segments so single-child chains stay compact.
    const target = initialPath || source.launchPath
    for (const entry of changeRows(tree.allFiles, true, closed, source, tree.ignoredFolders)) {
      if (entry.kind === 'folder' && entry.path && !target?.startsWith(entry.path))
        closed.add(entry.path)
    }
    return closed
  })
  const [folderFocus, focusFolder] = useState<string | undefined>(
    initialPath ? undefined : source.launchPath
  )
  const [viewHint, setViewHint] = useState(false)
  const [hoverPath, setHoverPath] = useState<string>()
  const [path, select] = useState(initialPath)
  const [top, setTop] = useState(0)
  const [freeScroll, setFreeScroll] = useState(false)
  const [mode, setMode] = useState<'list' | 'peek' | 'full'>('list')
  const [orientation, setOrientation] = useState<SplitLayout>(
    () => checkout?.layout ?? previewPreference?.loadLayout?.() ?? 'rows'
  )
  const [ratios, setRatios] = useState(
    () => checkout?.ratios ?? {
      rows: previewPreference?.loadRatio?.('rows') ?? 0.55,
      columns: previewPreference?.loadRatio?.('columns') ?? 0.38,
    }
  )
  const [previewMode, setPreviewMode] = useState<PreviewMode>(() => previewPreference?.load() ?? 'diff')
  const [markdownMode, setMarkdownMode] = useState(() => previewPreference?.loadMarkdown?.())
  const [tabHint, setTabHint] = useState('')
  const [copyHint, setCopyHint] = useState('')
  const anchor = useRef<number | undefined>(undefined)
  const [jump, setJump] = useState<{ path: string; fragment: string }>()
  const [menu, setMenu] = useState<'filter' | 'keys' | Worktree[] | MenuTarget>()
  const target = typeof menu === 'object' && !Array.isArray(menu) ? menu : undefined
  const [filterFocus, focusFilter] = useState<Filter>()
  const [notice, say] = useState(themeIssues.length ? 'Check theme.json' : '')
  const [focused, setFocused] = useState(true)
  useBlur(() => {
    setFocused(false)
    if (target) cancel()
  })
  useFocus(() => setFocused(true))
  const refresh = (next?: ReviewState) => setTree(next ?? readState(source))
  function manualRefresh() {
    refresh()
    if (graphics !== false) redrawIcons()
    say('Refreshed')
  }
  useEffect(() => {
    if (focused) return source.subscribe?.(refresh)
  }, [source, focused])
  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => say(''), 2400)
    return () => clearTimeout(timeout)
  }, [notice])

  const { rows, allFiles, branch, error, ignoredFolders } = tree
  const showAll = filter === 'All files'
  const files = showAll ? allFiles : rows
  const launchPath = source.launchPath
  const entries = useMemo(
    () =>
      changeRows(
        files, treeView, folded,
        { projectName: source.projectName, launchPath: showAll ? launchPath : undefined },
        showAll ? ignoredFolders : undefined
      ),
    [files, treeView, folded, source.projectName, showAll, launchPath, ignoredFolders]
  )
  const file =
    files.find((f) => f.path === path) ??
    (launchPath ? files.find((f) => f.path.startsWith(launchPath)) : undefined) ??
    files.find((f) => f.state !== 'ignored') ??
    files[0]
  const tabs = useFileTabs(allFiles, files, file?.path)
  const { scroll, context } = tabs.view
  const setScroll = (scroll: number) => tabs.update({ scroll })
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
  const empty = !files.length && !(showAll && treeView && ignoredFolders?.size)
  useEffect(() => {
    if (folderIndex < 0) focusFolder(undefined)
  }, [folderIndex])
  useEffect(() => {
    // Never replace a vanished preview with the contents of e.g. .env.
    if (!file || (file.state === 'ignored' && file.path !== path)) setMode('list')
    if (file?.path !== path) {
      select(file?.path)
    }
  }, [file, path])

  const detail = !!file && (mode === 'full' || (mode === 'peek' && h < 16))
  const split = mode === 'peek' && !!file && !detail
  const tallPreview = h >= 28
  const titleHeight = tallPreview ? 3 : 1
  const changed = file?.state === 'changed'
  const markdown = isMarkdown(file)
  const pictureKind = source.image && imageKind(file)
  function preferred(f: FileChange): DisplayMode {
    if (source.image && imageKind(f)) return 'image'
    if (f.state === 'changed') return isMarkdown(f) ? markdownMode ?? previewMode : previewMode
    return isMarkdown(f) && markdownMode !== 'file' ? 'markdown' : 'file'
  }
  const detailGap = detail && tallPreview && (changed || markdown || !!pictureKind)
  const headH = detail ? titleHeight + 1 + Number(detailGap) : listHeader
  const helpOpen = !detail && !tiny && menu === 'keys'
  const help = shortcutLayout(w, h)
  const helpEdges = useMenuEdges(graphics !== false && !tiny && w >= 28, help.width, renderer.resolution, w, h)
  const filterOpen = !detail && menu === 'filter'
  const worktrees = source.worktrees
  const choices = !detail && Array.isArray(menu) ? menu : undefined
  const picker = choices && worktreeLayout(w, h, choices.length)
  const filterTop = headH - (tiny ? 0 : 1)
  const filterBorder = h - filterTop >= filters.length + 2
  const spaced = h - filterTop >= filters.length * 2 + 1
  const filterHeight = filters.length + (filterBorder ? 2 : 0) + (spaced ? filters.length - 1 : 0)
  // All files has both the longest label and the largest count.
  const filterWidth = Math.max(15, filters[0].length + String(allFiles.length).length + 5)
  const edges = useMenuEdges(graphics !== false && filterBorder, filterWidth, renderer.resolution, w, h)
  const space = Math.max(1, h - headH)
  const inset = split && h >= 20 ? 1 : 0
  const previewHeader = titleHeight + inset + 1
  const canSplitColumns = w >= minColumnsWidth
  const sideBySide = split && canSplitColumns && orientation === 'columns'
  const direction = sideBySide ? 'columns' : 'rows'
  const panes = splitGeometry(sideBySide, w, space, previewHeader, stride, ratios[direction])
  const listW = split ? panes.listWidth : w
  const listH = split ? panes.listHeight : space
  const paneW = split ? panes.paneWidth : w
  const paneH = split ? panes.paneHeight : space
  const capacity = Math.max(1, Math.floor(listH / stride))
  const pinned = entries[0]?.path === '' && capacity > 1 ? 1 : 0
  const listScrollable = count > capacity
  const rowWidth = listW - (listScrollable ? 2 : 0)
  // The wheel moves the viewport independently. Explicit navigation reveals the selection.
  const start = clamp(
    freeScroll ? top : Math.max(index - capacity + 1, Math.min(top, index - pinned)),
    count - capacity
  )
  const displayed = entries.slice(start, start + capacity)
  if (pinned && start > 0) displayed[0] = entries[0]!
  const colors = displayed.map((entry) =>
    entry === cursor ? c.ui.selection : entry.path === hoverPath ? c.ui.hover : c.ui.background
  )
  useEffect(() => {
    if (!detail && top !== start) setTop(start)
  }, [start, top, detail])
  const showDiff = detail || split
  const showModes = showDiff && (changed || markdown || !!pictureKind)
  const requested = tabs.view.mode ?? (file ? preferred(file) : 'file')
  const available =
    requested === 'image'
      ? !!pictureKind
      : requested === 'markdown'
      ? markdown
      : requested === 'file' || changed
  const activeMode = available ? requested : pictureKind ? 'image' : 'file'
  const showingImage = activeMode === 'image'
  const sourceMode = activeMode === 'markdown' || activeMode === 'image' ? 'file' : activeMode
  const bodyH = Math.max(1, paneH - (split ? previewHeader : 0))
  const picture = useImagePreview(
    source, showDiff && showingImage ? file : undefined,
    previewBounds({ width: paneW, height: bodyH }, { width: w, height: h }, renderer.resolution)
  )
  const previewY = (detail ? 0 : h - paneH) + (tallPreview ? 1 : 0)
  const popup = target && contextLayout(target, menuActions(target), w, h)
  const overlaps = (y: number) => !!popup && y >= popup.top && y < popup.top + popup.height
  const coveredImage = popup && popup.top + popup.height > h - bodyH && popup.left + popup.width > w - paneW
  const coveredTitle =
    overlaps(previewY) ||
    (picker && previewY < picker.top + picker.height) ||
    (helpOpen && previewY < help.top + help.height) ||
    (filterOpen && !sideBySide && previewY < filterTop + filterHeight)
  const { nameColumn, plusWidth, minusWidth } = useMemo(() => {
    let nameColumn = 0,
      plusWidth = 1,
      minusWidth = 1
    for (const f of files) {
      nameColumn = Math.max(nameColumn, Bun.stringWidth(clean(basename(f.path))))
      plusWidth = Math.max(plusWidth, String(f.plus ?? 0).length)
      minusWidth = Math.max(minusWidth, String(f.minus ?? 0).length)
    }
    return { nameColumn, plusWidth, minusWidth }
  }, [files])
  const columns = {
    nameColumn: rowWidth >= 48 ? Math.min(nameColumn + 1, Math.floor(rowWidth * 0.39)) : 0,
    plusWidth,
    minusWidth,
  }
  const sourceLines = useMemo(
    () => (showDiff && !showingImage && file ? readPreview(source, file, sourceMode, context) : []),
    [source, file, showDiff, showingImage, sourceMode, context]
  )
  // The repository refreshes every two seconds. Reflow only when text or width changes.
  const document = useMemo(
    () => activeMode === 'markdown' && showDiff ? sourceLines.map((l) => l.body).join('\n') : undefined,
    [activeMode, showDiff, sourceLines]
  )
  const rendered = useMemo(
    () => (document === undefined ? undefined : markdownRows(document, Math.max(8, paneW - 6))),
    [document, paneW]
  )
  const lines = rendered ?? sourceLines
  // A quiet list can otherwise keep a large document's heap until the next
  // allocation burst. Wait for the view to settle and skip rapid reopens.
  const largeText = lines.length >= 10000
  const wasLarge = useRef(false)
  useEffect(() => {
    const released = wasLarge.current && !largeText
    wasLarge.current = largeText
    if (!released) return
    const timer = setTimeout(() => Bun.gc(true), 250)
    return () => clearTimeout(timer)
  }, [largeText])
  const syntax = useSyntax(file?.path ?? '', lines)
  // Measure the whole document once so vertical scrolling never moves the
  // gutter or changes the horizontal range. Markdown wraps to fit instead.
  const { lineDigits, longest } = useMemo(() => {
    let maxLine = 0, longest = 0
    if (!rendered) {
      for (const line of sourceLines) {
        maxLine = Math.max(maxLine, line.before ?? 0, line.after ?? 0)
        if (line.type === 'context' || line.type === 'add' || line.type === 'del')
          longest = Math.max(longest, Bun.stringWidth(line.body))
      }
    }
    return { lineDigits: String(maxLine).length, longest }
  }, [sourceLines, rendered])
  const digits = Math.max(paneW >= 48 ? 2 : 1, lineDigits)
  // Decide the gutter before reserving the bottom row. That row can itself
  // make the vertical scrollbar necessary when the file fits exactly.
  const initialWidth = paneW - (lines.length > bodyH ? 2 : 0)
  const singleGutter = initialWidth < 44
  const gutter = singleGutter ? digits : digits * 2 + 1
  const margin = activeMode === 'file' ? digits + 7 : gutter + 6
  const horizontal = bodyH > 1 && longest > Math.max(1, initialWidth - margin)
  const previewH = bodyH - Number(horizontal)
  const offset = clamp(scroll, lines.length - previewH)
  const visible = lines.slice(offset, offset + previewH)
  const scrollable = lines.length > previewH
  const previewWidth = scrollable ? paneW - 2 : paneW
  const codeWidth = Math.max(1, previewWidth - margin)
  const maxPan = Math.max(0, longest - codeWidth)
  const pan = clamp(tabs.view.pan, maxPan)
  useLayoutEffect(() => {
    if (showDiff && tabs.view.pan !== pan) tabs.update({ pan })
  }, [showDiff, tabs.view.pan, pan])
  const viewport = useRef<BoxRenderable>(null)
  useLayoutEffect(() => {
    renderer.clearSelection()
    setCopyHint('')
  }, [renderer, file?.path, mode, activeMode, context, offset, pan, previewWidth, previewH, menu])
  useEffect(() => {
    function selected() {
      setCopyHint(previewSelection(renderer.getSelection(), viewport.current) ? 'C · Copy' : '')
    }
    renderer.on('selection', selected)
    return () => {
      renderer.off('selection', selected)
    }
  }, [renderer])
  useEffect(() => {
    if (!copyHint) return
    const timeout = setTimeout(() => setCopyHint(''), 2400)
    return () => clearTimeout(timeout)
  }, [copyHint])
  const layout = previewTabs(changed, markdown, paneW - 2, activeMode, pictureKind)
  const modeWidth = showModes ? layout.width : 4
  const imageInfo =
    picture && 'info' in picture ? (file?.code === 'D' ? 'HEAD  ·  ' : '') + picture.info : ''
  const range = showingImage
    ? paneW >= modeWidth + imageInfo.length + 4
      ? imageInfo
      : imageInfo.split('  ·  ')[0]!
    : scrollable
    ? offset + 1 + '–' + (offset + visible.length) + ' / ' + lines.length
    : ''
  useLayoutEffect(() => {
    if (!showDiff) return
    if (jump) {
      setJump(undefined)
      if (jump.path !== file?.path) return
      const fragment = jump.fragment
      const heading = headingSlug(fragment)
      const number = /^L(\d+)(?:-L?\d+)?$/i.exec(fragment)
      let index = fragment ? rendered?.findIndex((row) => row.heading === heading) ?? -1 : 0
      if (index < 0 && number) index = lines.findIndex((row) => row.after === Number(number[1]))
      if (index < 0) say('Section not found')
      else setScroll(clamp(index, lines.length - previewH))
      return
    }
    const target = anchor.current
    anchor.current = undefined
    if (target !== undefined) {
      const match = lines.findIndex((line) => line.after !== undefined && line.after >= target)
      setScroll(clamp(match < 0 ? lines.length : match, lines.length - previewH))
    } else if (scroll !== offset) setScroll(offset)
  }, [lines, offset, scroll, previewH, showDiff, jump])
  const find = usePreviewFind(
    showDiff && !showingImage && !menu ? file?.path : undefined,
    lines, paneW, previewH, codeWidth, offset, pan, maxPan, tabs.update
  )

  function cancel() {
    setMenu(undefined)
    focusFilter(undefined)
    say('')
    setTabHint('')
  }
  function toggleWorktrees() {
    cancel()
    setHoverPath(undefined)
    if (!worktrees || choices) return
    try {
      const items = worktrees.list()
      if (items.length) setMenu(items)
      else say('No worktrees')
    } catch {
      say('Cannot list worktrees')
    }
  }
  function switchWorktree(path: string) {
    if (!worktrees || path === worktrees.current) return cancel()
    // Load before replacing the keyed view so a failed switch keeps the old tabs and subscription.
    const next = worktrees.open(path)
    const tree = next.snapshot()
    onWorktreeChange?.(path)
    onSwitch({ source: next, tree, filter, treeView, layout: orientation, ratios })
  }
  function switchLayout() {
    cancel()
    setHoverPath(undefined)
    const next = sideBySide ? 'rows' : 'columns'
    setOrientation(next)
    if (previewPreference?.saveLayout?.(next) === false) say('Layout not saved')
  }
  function resizeSplit(position: number, commit: boolean) {
    const ratio = panes.ratioAt(sideBySide ? position : position - headH)
    setRatios((prev) => ({ ...prev, [direction]: ratio }))
    if (commit && previewPreference?.saveRatio?.(direction, ratio) === false) say('Split not saved')
  }
  function changePreview(next: DisplayMode, padding: number) {
    const n = clamp(padding, 99)
    if (next === activeMode && n === context && (!markdown || next === markdownMode)) return
    cancel()
    // Keep the same worktree line in view when the number of displayed rows changes.
    anchor.current =
      offset && (next !== activeMode || n !== context)
        ? visible.find((line) => line.after !== undefined)?.after
        : undefined
    if (markdown) {
      if (next !== markdownMode) {
        setMarkdownMode(next)
        if (previewPreference?.saveMarkdown?.(next) === false) say('Preview mode not saved')
      }
    } else if (
      !pictureKind &&
      changed &&
      next !== 'image' &&
      next !== 'markdown' &&
      next !== previewMode
    ) {
      setPreviewMode(next)
      if (previewPreference?.save(next) === false) say('Preview mode not saved')
    }
    tabs.update({ mode: next, context: n, ...(markdown ? { pan: 0 } : {}) })
  }
  function pick(f: FileChange, next?: 'peek' | 'full') {
    cancel()
    setFreeScroll(false)
    focusFolder(undefined)
    select(f.path)
    if (next) {
      tabs.open(f.path, preferred(f))
      setMode(next)
    }
  }
  function followLink(href: string) {
    if (!file) return
    const target = resolveMarkdownLink(file.path, href, allFiles)
    cancel()
    if (target.kind === 'error') return say(target.message)
    if (target.kind === 'web') {
      if (!openWebLink) return say('Browser unavailable')
      void openWebLink(target.url)
        .then((ok) => {
          if (!ok) say('Cannot open link')
        })
        .catch(() => say('Cannot open link'))
      return
    }
    setFreeScroll(false)
    // A link can be followed from the temporary keyboard preview, too.
    tabs.open(file.path, activeMode)
    if (target.kind === 'folder') {
      setTreeView(true)
      setFilter('All files')
      const next = new Set([...folded].filter((folder) => !target.path.startsWith(folder)))
      setFolded(next)
      const entry = changeRows(allFiles, true, next, source, ignoredFolders).find(
        (e) => e.kind === 'folder' && e.path.startsWith(target.path)
      )
      focusFolder(entry?.path)
      setMode(h < 16 ? 'list' : 'peek')
      return
    }
    const { file: destination, fragment } = target
    if (!showAll && destination.state !== 'changed') setFilter('All files')
    if (treeView)
      setFolded(new Set([...folded].filter((folder) => !destination.path.startsWith(folder))))
    focusFolder(undefined)
    select(destination.path)
    const pictureLink = source.image && imageKind(destination)
    tabs.open(
      destination.path,
      pictureLink ? 'image' : isMarkdown(destination) ? 'markdown' : 'file',
      fragment !== undefined || !!pictureLink
    )
    if (!pictureLink && fragment !== undefined) setJump({ path: destination.path, fragment })
  }
  function selectTab(path: string) {
    const target = files.find((f) => f.path === path)
    if (!target) return
    if (treeView) setFolded(new Set([...folded].filter((folder) => !path.startsWith(folder))))
    pick(target, mode === 'full' ? 'full' : 'peek')
  }
  function closeTabs(paths: string[] | 'all') {
    cancel()
    const removed = paths === 'all' ? 'all' : new Set(paths)
    tabs.close(removed)
    if (removed === 'all') return setMode('list')
    if (!file || !removed.has(file.path)) return
    const i = tabs.paths.indexOf(file.path)
    const neighbor = tabs.paths.slice(i + 1).find((p) => !removed.has(p))
      ?? tabs.paths.slice(0, i).findLast((p) => !removed.has(p))
    if (neighbor) selectTab(neighbor)
    else setMode('list')
  }
  function closeTab(path: string) {
    closeTabs([path])
  }
  function openMenu(kind: MenuTarget['kind'], path: string, event?: MouseEvent) {
    if (event && event.button !== 2) return
    event?.stopPropagation()
    event?.preventDefault()
    cancel()
    setHoverPath(undefined)
    const x = event?.x ?? (kind === 'tab' && sideBySide ? listW + 2 : 2)
    const y = event?.y ?? (kind === 'tab' ? previewY : headH + Math.max(0, index - start) * stride)
    setMenu({ kind, path, x, y })
  }
  async function copyPath(path: string) {
    cancel()
    const status = await copyText?.(path).catch(() => 'failed')
    say(status === 'copied' ? 'Path copied' : status === 'sent' ? 'Sent to terminal' : 'Copy failed')
  }
  function menuActions(item: MenuTarget) {
    const relative = item.path.replace(/\/$/, '') || '.'
    const absolute = worktrees && resolve(worktrees.current, relative)
    const groups = item.kind === 'tab'
      ? tabActions(item.path, file?.path, tabs.paths, files, h, closeTabs)
      : []
    groups.push([
      { label: 'Copy Path', disabled: !absolute || !copyText, run: () => absolute && copyPath(absolute) },
      { label: 'Copy Relative Path', disabled: !copyText, run: () => copyPath(relative) },
    ])
    if (absolute && revealInFinder) groups.push([{
      label: 'Reveal in Finder',
      run: async () => {
        cancel()
        if (!await revealInFinder(absolute).catch(() => false)) say('Cannot reveal in Finder')
      },
    }])
    return groups
  }
  function switchView() {
    cancel()
    setFreeScroll(false)
    focusFolder(undefined)
    setTop(0)
    if (!treeView && file) {
      setFolded(new Set([...folded].filter((folder) => !file.path.startsWith(folder))))
    }
    setTreeView(!treeView)
  }
  function toggleFolder(folder: string) {
    cancel()
    setFreeScroll(false)
    const next = new Set(folded)
    if (showAll && ignoredFolders?.get(folder) === false && source.expandIgnored) {
      try {
        const updated = source.expandIgnored(folder)
        if (!updated.ignoredFolders?.get(folder)) say('Folder unavailable')
        setTree(updated)
        next.delete(folder)
      } catch {
        say('Folder unavailable')
        return
      }
    } else if (!next.delete(folder)) next.add(folder)
    setFolded(next)
    focusFolder(folder)
  }
  function switchFilter(next: Filter) {
    cancel()
    setFreeScroll(false)
    if (filter === next) return
    focusFolder(undefined)
    setFilter(next)
    setTop(0)
    if (next === 'All files' || file?.state === 'changed') return
    select(rows[0]?.path)
    setMode('list')
  }
  function seekList(position: number | ((previous: number) => number)) {
    if (!listScrollable) return
    setFreeScroll(true)
    setTop(position)
  }
  function scrollList(n: number) {
    seekList((previous) => clamp(previous + n, count - capacity))
  }
  function moveList(n: number) {
    setFreeScroll(false)
    cancel()
    if (!count) return
    const dest = entries[clamp(index + n, count - 1)]!
    if (dest.kind === 'folder') focusFolder(dest.path)
    else pick(dest.file)
  }
  function moveDiff(amount: number) {
    cancel()
    tabs.update(({ scroll }) => ({ scroll: clamp(scroll + amount, lines.length - previewH) }))
  }
  function moveAcross(amount: number) {
    if (maxPan) tabs.update(({ pan }) => ({ pan: clamp(pan + amount, maxPan) }))
  }
  function back() {
    cancel()
    if (mode === 'full' && h >= 16) return setMode('peek')
    setMode('list')
  }
  async function copySelection(text: string, success = 'Copied') {
    const selection = renderer.getSelection()
    const status = await copyText?.(text).catch(() => 'failed')
    if (renderer.getSelection() !== selection) return
    setCopyHint(status === 'copied' ? success : status === 'sent' ? 'Sent to terminal' : 'Copy failed')
  }
  useKeyboard((k) => {
    const key = k.name
    if (target) {
      if (key === 'escape' || key === 'backspace' || key === 'm') cancel()
      return
    }
    if (key === 'c' && k.super && k.option) {
      k.preventDefault()
      if (k.repeated || menu || !showDiff || showingImage || !file) return
      const location = previewLocation(renderer.getSelection(), viewport.current, file.path, visible)
      if (location) void copySelection(location, 'Location copied')
      else setCopyHint('Select preview text')
      return
    }
    // Find keeps keyboard focus even after a drag in the preview. Only a
    // completed selection in the preview takes precedence over typing "c".
    if (!menu && showDiff && (key === 'c' || (!find.open && key === 'escape'))) {
      const text = previewSelection(renderer.getSelection(), viewport.current)
      if (text) {
        k.preventDefault()
        if (key === 'escape') {
          renderer.clearSelection()
          setCopyHint('')
        } else if (!k.repeated) void copySelection(text)
        return
      }
    }
    if (find.handle(k, () => {
      const selected = previewSelection(renderer.getSelection(), viewport.current)
      renderer.clearSelection()
      setCopyHint('')
      return selected
    })) return
    if (key === 'q' || (k.ctrl && key === 'c')) {
      onClose()
      return
    }
    if (k.ctrl || k.meta) return
    if (key === 'escape' || key === 'backspace') return menu ? cancel() : back()
    if (key === 't' && !detail && worktrees && !k.repeated) return toggleWorktrees()
    if (choices) return
    if (!menu && key === 'm' && !k.repeated) {
      if (showDiff && file) openMenu('tab', file.path)
      else if (cursor) openMenu('tree', cursor.path)
      return
    }
    if (showDiff && !menu && file) {
      if (key === 'w' && !k.repeated) return closeTab(file.path)
      if (k.sequence === '{' || k.sequence === '}') {
        const i = tabs.paths.indexOf(file.path) + (k.sequence === '{' ? -1 : 1)
        return selectTab(tabs.paths[(i + tabs.paths.length) % tabs.paths.length]!)
      }
    }
    if (showModes && !menu) {
      if (pictureKind && key === '4') return changePreview('image', context)
      if (pictureKind !== 'raster' && key === '1') return changePreview('file', context)
      if (changed && key === '2') return changePreview('diff', context)
      if (markdown && key === '4') return changePreview('markdown', context)
      if (pictureKind !== 'raster' && changed && key === '3') return changePreview('full', context)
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
    if (key === 'r' && !k.repeated) return manualRefresh()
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
    if (showDiff && (key === 'left' || key === 'right')) moveAcross(key === 'left' ? -8 : 8)
  })

  if (w < minPaneWidth || h < 7)
    return <text fg={c.ui.notice}>{clip(' Resize to 28 × 7 · q quit', w)}</text>
  const filterLabel = showAll && w < 38 ? 'All' : filter
  const viewLabel =
    (split ? 'Hide' : 'View') +
    (w >= 40 ? (showingImage ? ' Image' : sourceMode === 'file' ? ' File' : ' Diff') : '')
  const toolbarGap = w >= 52 ? 3 : 1
  const room = w - filterLabel.length - viewLabel.length - 13 - toolbarGap
  const options = filterOpen
    ? filters.map((value) => ({
        value,
        count: value === 'All files' ? allFiles.length : rows.length,
      }))
    : []
  const headerActions = (
    <GraphicIcons.Provider value={!overlaps((detail ? tallPreview : roomy) ? 1 : 0) && graphics}>
      <HeaderButton
        name="refresh"
        tall={detail ? tallPreview : roomy}
        onPress={manualRefresh}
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
    ? showingImage
      ? range
      : range || offset + 1 + ' / ' + lines.length
    : listScrollable
    ? start + 1 + '–' + (start + capacity - pinned) + ' / ' + (count - pinned)
    : ''
  const hint = viewHint ? (treeView ? 'List view · v' : 'Tree view · v') : ''
  const modeBar = showModes && (
    <PreviewModes mode={activeMode} context={context} layout={layout} onChange={changePreview} />
  )
  // Prefer the copy shortcut over the line range. Keep it visible on narrow splits.
  const previewHint = copyHint || tabHint
  const compactCopy = copyHint && paneW < modeWidth + copyHint.length + 6
  const showPosition = !notice && w >= modeWidth + position.length + (copyHint ? copyHint.length + 6 : 4)
  const fileTabs = (width: number) =>
    file && (
      <FileTabs
        width={width}
        tall={tallPreview}
        current={file.path}
        paths={tabs.paths}
        onSelect={selectTab}
        onClose={closeTab}
        onContextMenu={(e, path) => openMenu('tab', path, e)}
        onHint={setTabHint}
      />
    )
  const splitRange = !copyHint && paneW >= modeWidth + range.length + 4 ? range : ''
  const hintRoom = paneW - modeWidth - splitRange.length - 6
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
            {tabs.paths.length > 1 && w >= 38 ? (
              <GraphicIcons.Provider value={!coveredTitle && graphics}>{fileTabs(w - 18)}</GraphicIcons.Provider>
            ) : (
              <box
                width={w - 18}
                height={titleHeight}
                justifyContent="center"
                onMouseDown={(e) => openMenu('tab', file.path, e)}
              >
                <PreviewTitle
                  path={source.projectName ? source.projectName + '/' + file.path : file.path}
                  width={w - 18}
                />
              </box>
            )}
            {headerActions}
          </box>
          <box height={1} flexDirection="row" paddingLeft={1} alignItems="center">
            {notice || compactCopy ? (
              <text fg={c.ui.notice}>{clip(notice || copyHint, w - 2)}</text>
            ) : (
              modeBar || <text fg={c.ui.secondary}>File</text>
            )}
            <box flexGrow={1} />
            {!notice && !compactCopy && previewHint && hintRoom >= 6 && (
              <text fg={c.ui.secondary}>{clip(previewHint, hintRoom, true)}</text>
            )}
            {!notice && !previewHint && showModes && sourceMode !== 'file' && (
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
              tall={roomy}
              onWorktrees={worktrees && toggleWorktrees}
              expanded={!!choices}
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
              <RowGap width={rowWidth - 2} below={stride === 2 ? colors[0] : c.ui.background} />
            </box>
          )}
        </>
      )}
      <box height={space} flexDirection={sideBySide ? 'row' : 'column'}>
        {!detail && (
          <box width={listW} height={listH} overflow="hidden" onMouseScroll={scrollWheel(scrollList)}>
            {displayed.map((entry, i) => {
              // Kitty draws images separately from terminal text. Keep the
              // covered rows in place but don't send images through the popup.
              const y = headH + i * stride
              const iconRight = 4 + Math.min(treeView ? entry.depth * 2 : 0, Math.floor(rowWidth / 4))
              const covered =
                (overlaps(y) && popup && iconRight > popup.left) ||
                (picker && y < picker.top + picker.height) ||
                (filterOpen && y < filterTop + filterHeight) ||
                (helpOpen && y < help.top + help.height && iconRight > w - help.width - 1)
              const row = {
                selected: entry === cursor,
                width: rowWidth,
                height: stride,
                rowColor: colors[i]!,
                below: colors[i + 1] ?? c.ui.background,
              }
              return (
                <box
                  key={entry.path}
                  width={rowWidth}
                  height={stride}
                  flexShrink={0}
                  onMouseDown={(e) => openMenu('tree', entry.path, e)}
                  {...pointer.hover(
                    () => setHoverPath(entry.path),
                    () => setHoverPath(undefined)
                  )}
                >
                  <GraphicIcons.Provider value={!covered && graphics}>
                    {entry.kind === 'folder' ? (
                      <FolderRow {...row} entry={entry} onToggle={() => toggleFolder(entry.path)} />
                    ) : (
                      <FileRow
                        {...row}
                        file={entry.file}
                        depth={treeView ? entry.depth : undefined}
                        {...columns}
                        onOpen={() => pick(entry.file, 'peek')}
                      />
                    )}
                  </GraphicIcons.Provider>
                </box>
              )
            })}
            {listScrollable && (
              <box position="absolute" right={0} top={pinned * stride}>
                <Scrollbar
                  length={listH - pinned * stride}
                  visible={capacity - pinned}
                  total={count - pinned}
                  offset={start}
                  onSeek={seekList}
                />
              </box>
            )}
            {empty && (error || !treeView || !folded.has('')) && (
              <box flexGrow={1} justifyContent="center" alignItems="center">
                <text fg={error ? c.ui.error : c.ui.secondary}>
                  {clip(error || (showAll ? 'No files' : '✓  Working tree clean'), listW - 2)}
                </text>
              </box>
            )}
          </box>
        )}
        {split && (
          <PreviewDivider
            key={direction}
            columns={sideBySide}
            length={sideBySide ? space : w}
            onResize={resizeSplit}
          />
        )}
        {showDiff && (
          <box width={paneW} height={paneH} overflow="hidden">
            {split && (
              <GraphicIcons.Provider value={!coveredTitle && graphics}>
                <box
                  height={titleHeight}
                  flexDirection="row"
                  alignItems="center"
                  paddingX={1}
                  backgroundColor={c.ui.header}
                >
                  {fileTabs(paneW - (canSplitColumns ? 14 : 10))}
                  {canSplitColumns && (
                    <HeaderButton
                      name={sideBySide ? 'rows' : 'columns'}
                      tall={tallPreview}
                      onPress={switchLayout}
                      onHover={(over) =>
                        setTabHint(over ? (sideBySide ? 'Stack panes' : 'Side by side') : '')
                      }
                    />
                  )}
                  <HeaderButton
                    name="expand"
                    tall={tallPreview}
                    onPress={() => pick(file, 'full')}
                    onHover={(over) => setTabHint(over ? 'Expand' : '')}
                  />
                  <HeaderButton
                    name="close"
                    tall={tallPreview}
                    onPress={back}
                    onHover={(over) => setTabHint(over ? 'Hide preview' : '')}
                  />
                </box>
                <box height={1} paddingX={1} flexDirection="row">
                  {compactCopy ? (
                    <text fg={c.ui.notice}>{copyHint}</text>
                  ) : (
                    modeBar || <text fg={c.ui.secondary}> File</text>
                  )}
                  <box flexGrow={1} />
                  {!compactCopy && previewHint && hintRoom >= 6 && (
                    <text fg={c.ui.secondary}>{clip(previewHint, hintRoom, true) + '  '}</text>
                  )}
                  {splitRange && <text fg={c.ui.secondary}>{splitRange}</text>}
                </box>
                {inset > 0 && <box height={inset} />}
              </GraphicIcons.Provider>
            )}

            {showingImage && !coveredTitle && !coveredImage && (
              <ImagePreview picture={picture} width={paneW} height={previewH} />
            )}
            {!showingImage && (
              <box
                height={previewH}
                flexDirection="row"
                overflow="hidden"
                onMouseScroll={scrollWheel(moveDiff, moveAcross)}
              >
                <box ref={viewport} width={previewWidth} height={previewH}>
                  {visible.map((line, i) =>
                    'parts' in line ? (
                      <MarkdownLine
                        key={offset + i}
                        line={line}
                        syntax={syntax?.[offset + i]}
                        matches={find.highlights(offset + i)}
                        onLink={followLink}
                        onHint={setTabHint}
                      />
                    ) : (
                      <PreviewLine
                        plain={activeMode === 'file'}
                        syntax={syntax?.[offset + i]}
                        matches={find.highlights(offset + i)}
                        key={offset + i}
                        line={line}
                        width={previewWidth}
                        codeWidth={codeWidth}
                        singleGutter={singleGutter}
                        pan={pan}
                        digits={digits}
                      />
                    )
                  )}
                </box>
                {scrollable && (
                  <Scrollbar
                    length={previewH}
                    total={lines.length}
                    offset={offset}
                    onSeek={setScroll}
                  />
                )}
                {find.overlay}
              </box>
            )}
            {horizontal && (
              <box
                height={1}
                paddingLeft={margin - 1}
                onMouseScroll={scrollWheel((n) => moveAcross(n * 3), moveAcross)}
              >
                <Scrollbar
                  horizontal
                  length={codeWidth}
                  total={longest}
                  offset={pan}
                  onSeek={(pan) => tabs.update({ pan })}
                />
              </box>
            )}
          </box>
        )}
      </box>
      {(filterOpen || helpOpen || choices || popup) && (
        <box
          position="absolute"
          top={0}
          left={0}
          width={w}
          height={h}
          zIndex={10}
          onMouseDown={(e) => {
            e.stopPropagation()
            cancel()
          }}
        >
          {popup ? (
            <ContextMenu layout={popup} />
          ) : picker && choices && worktrees ? (
            <WorktreeMenu
              layout={picker}
              items={choices}
              current={worktrees.current}
              onSelect={switchWorktree}
            />
          ) : helpOpen ? (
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
