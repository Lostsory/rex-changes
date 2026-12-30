import { test, expect } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { act, useState } from 'react'
import { ImageRenderable, RGBA, TextAttributes } from '@opentui/core'
import { testRender } from '@opentui/react/test-utils'
import { Panel } from '../src/tui/panel'
import { fileIcon, GraphicIcons, Icon, iconPng } from '../src/tui/icons'
import { palette } from '../src/theme/theme'
import { menuEdges } from '../src/tui/menus'
import { openRepository } from '../src/git/repository'
import { localPreviewPreference } from '../src/hosts/previewPreference'
import sharp from 'sharp'

test('Rex filter popup has matching curved background edges', async () => {
  const [top, bottom] = await menuEdges(16, 18, 35, palette.popup.active)
  const pixels = await sharp(top).removeAlpha().raw().toBuffer()
  const color = (x: number, y: number) =>
    pixels.subarray((288 * y + x) * 3, (288 * y + x) * 3 + 3).toString('hex')
  expect(color(0, 0)).toBe(palette.ui.background.slice(1))
  expect(color(287, 0)).toBe(palette.ui.background.slice(1))
  expect(color(144, 0)).toBe(palette.popup.background.slice(1))
  expect(color(144, 17)).toBe(palette.popup.background.slice(1))
  expect(color(144, 18)).toBe(palette.popup.active.slice(1))
  expect(color(17, 34)).toBe(palette.popup.background.slice(1))
  expect(color(18, 34)).toBe(palette.popup.active.slice(1))
  expect(color(269, 34)).toBe(palette.popup.active.slice(1))
  expect(color(270, 34)).toBe(palette.popup.background.slice(1))
  expect(await sharp(bottom).flip().removeAlpha().raw().toBuffer()).toEqual(pixels)
})

test('Seti file names take precedence over extensions and icon backgrounds follow the row', async () => {
  expect(
    [
      'README.md',
      'AGENTS.md',
      'CONTRIBUTING.md',
      'LICENSE.emilkowalski',
      'Makefile',
      '.gitignore',
      'skills-lock.json',
      'src/component.tsx',
      'src/说明.ts',
    ].map(fileIcon)
  ).toEqual(['info', 'markdown', 'license', 'license', 'makefile', 'git', 'json', 'react', 'typescript'])
  expect(await iconPng('../outside')).toBeUndefined()
  expect(await iconPng('folder')).not.toEqual(await iconPng('openFolder'))
  for (const background of [palette.ui.background, palette.ui.hover, palette.ui.selection]) {
    for (const name of ['folder', 'openFolder', 'refresh', 'help', 'typescript', 'react']) {
      const png = await iconPng(name, background)
      if (!png && ['typescript', 'react'].includes(name)) continue // Zed is optional.
      expect(png).toBeDefined()
      const pixels = await sharp(png).ensureAlpha().raw().toBuffer()
      expect(pixels.length).toBe(64 * 64 * 4)
      expect(pixels.subarray(0, 3).toString('hex')).toBe(background.slice(1))
      expect(pixels.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true)
    }
  }
})

test('folder toggles keep the same image node, coordinates and outline', async () => {
  function Demo() {
    const [open, setOpen] = useState(false)
    return (
      <GraphicIcons.Provider value={true}>
        <box id="folder" paddingLeft={4} height={1} onMouseDown={() => setOpen(!open)}>
          <Icon
            name={open ? 'openFolder' : 'folder'}
            background={open ? palette.ui.selection : palette.ui.background}
          />
        </box>
      </GraphicIcons.Provider>
    )
  }
  const closed = await iconPng('folder')
  const opened = await iconPng('openFolder', palette.ui.selection)
  const view = await testRender(<Demo />, { width: 32, height: 5 })
  try {
    await act(async () => {
      await view.flush()
    })
    const icon = () => view.renderer.root.findDescendantById('folder')!.getChildren()[0]!
    const original = icon()
    if (!(original instanceof ImageRenderable)) throw Error('Expected a folder image')
    for (const expected of [opened, closed, opened, closed]) {
      await act(async () => {
        await view.mockMouse.click(4, 0)
      })
      await act(async () => {
        await view.flush()
      })
      expect(icon()).toBe(original)
      expect(original.source).toBe(expected)
      expect([original.x, original.y, original.width, original.height]).toEqual([4, 0, 2, 1])
    }
  } finally {
    await act(async () => {
      await view.dispose()
    })
  }
  const bounds = async (name: string) => {
    const pixels = await sharp(await iconPng(name))
      .removeAlpha()
      .raw()
      .toBuffer()
    const columns = Array.from({ length: 64 }, (_, x) => x).filter((x) =>
      pixels.some((value, i) => i % 192 === x * 3 && value > 50)
    )
    return [columns[0], columns.at(-1)]
  }
  expect(await bounds('openFolder')).toEqual(await bounds('folder'))
  for (const bg of [palette.ui.background, palette.ui.hover, palette.ui.selection]) {
    for (const name of ['folder', 'openFolder']) {
      for (const changed of [false, true]) {
        const image = await iconPng(changed ? name + ':changed' : name, bg)
        const pixels = await sharp(image).removeAlpha().raw().toBuffer()
        const dot = (51 * 64 + 52) * 3
        expect(pixels.subarray(dot, dot + 3).toString('hex') === palette.folders.dot.slice(1)).toBe(
          changed
        )
      }
    }
  }
  const refresh = await bounds('refresh')
  const help = await bounds('help')
  expect(help[0]).toBe(refresh[0])
  expect(Math.abs(help[1]! - refresh[1]!)).toBeLessThanOrEqual(1)
  for (const icon of ['expand', 'close']) {
    const [left, right] = await bounds(icon)
    expect(left! + right!).toBe(63)
    expect(right! - left!).toBeGreaterThan(34)
  }
})

test('an injected source can refresh the panel and unsubscribe on unmount', async () => {
  let notify: (() => void) | undefined
  let name = 'original.ts'
  const source = {
    snapshot: () => ({
      branch: 'demo',
      rows: [],
      allFiles: [{ path: name, code: '', state: 'clean' as const }],
    }),
    preview: () => [],
    subscribe(refresh: () => void) {
      notify = refresh
      return () => {
        notify = undefined
      }
    },
  }
  const view = await testRender(<Panel source={source} onClose={() => {}} />, { width: 60, height: 18 })
  try {
    await act(async () => {
      await view.flush()
    })
    expect(view.captureCharFrame()).toContain('original.ts')
    expect(notify).toBeDefined()
    name = 'updated.ts'
    await act(async () => {
      notify?.()
    })
    await act(async () => {
      await view.flush()
    })
    expect(view.captureCharFrame()).toContain('updated.ts')
  } finally {
    await act(async () => {
      await view.dispose()
    })
  }
  expect(notify).toBeUndefined()
})

test('reopening a panel restores the last explicit preview mode', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rex state-'))
  const changed = { path: 'edit.ts', code: 'M', state: 'changed' as const, plus: 1, minus: 1 }
  const source = {
    snapshot: () => ({ branch: 'test', rows: [changed], allFiles: [changed] }),
    preview: () => [],
  }
  try {
    const path = join(home, 'rex-changes', 'preview-mode')
    expect(localPreviewPreference(home).load()).toBe('diff')
    for (const [current, key, next] of [
      ['diff', '3', 'full'],
      ['full', '1', 'file'],
      ['file', '2', 'diff'],
    ] as const) {
      const view = await testRender(
        <Panel source={source} previewPreference={localPreviewPreference(home)} onClose={() => {}} />,
        { width: 65, height: 30 }
      )
      try {
        await act(async () => {
          await view.flush()
        })
        await act(async () => {
          view.mockInput.pressKey(' ')
        })
        await act(async () => {
          await view.flush()
        })
        const frame = view.captureCharFrame()
        expect(frame).toContain(current === 'file' ? 'Hide File' : 'Hide Diff')
        expect(frame.includes('3 lines')).toBe(current === 'diff')
        await act(async () => {
          view.mockInput.pressKey(key)
        })
        expect(localPreviewPreference(home).load()).toBe(next)
      } finally {
        await act(async () => {
          await view.dispose()
        })
      }
    }
    writeFileSync(path, 'unknown')
    expect(localPreviewPreference(home).load()).toBe('diff')
    expect(localPreviewPreference(path).save('full')).toBe(false)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('Rex-sized panel: read-only review, filters, preview, diff and resize', async () => {
  const dir = execFileSync('sh', [import.meta.dir + '/../scripts/demo.sh'], { encoding: 'utf8' }).trim()
  const index = () => execFileSync('git', ['-C', dir, 'ls-files', '--stage'], { encoding: 'utf8' })
  const before = index()
  let closed = false
  const view = await testRender(
    <Panel
      source={openRepository(dir + '/src/settings')}
      initialPath="src/components/theme.ts"
      onClose={() => {
        closed = true
      }}
    />,
    {
      width: 64,
      height: 100,
    }
  )
  const { mockMouse, mockInput, captureCharFrame: frame } = view
  async function interact(fn: () => Promise<void> | void) {
    await act(async () => {
      await fn()
    })
    await act(async () => {
      await view.flush()
    })
  }
  function locate(s: string) {
    const rows = frame().split('\n')
    const y = rows.findIndex((row) => row.includes(s))
    if (y < 0) throw Error('Missing ' + s + ' in ' + frame())
    return { x: Bun.stringWidth(rows[y]!.split(s)[0]), y }
  }
  const click = (s: string) => interact(() => mockMouse.click(locate(s).x, locate(s).y))
  const press = (s: string) => interact(() => mockInput.pressKey(s))
  function expectFolderStyle(name: string, color: string) {
    const row = view.captureSpans().lines[locate(name).y]!
    const label = row.spans.find((span) => span.text.includes(name))
    expect(label?.fg.toInts()).toEqual(RGBA.fromHex(color).toInts())
    expect(Boolean(label!.attributes & TextAttributes.BOLD)).toBe(palette.folders.bold)
  }
  function expectHighlight(y: number, color: string) {
    const { lines, cols } = view.captureSpans()
    const rows = frame().split('\n')
    expect(rows[y - 1]).toBe(' ' + '▂'.repeat(cols - 2) + ' ')
    expect(rows[y + 1]).toBe(' ' + '▆'.repeat(cols - 2) + ' ')
    for (const line of lines.slice(y - 1, y + 2)) {
      for (const edge of [line.spans[0]!, line.spans.at(-1)!]) {
        expect(edge.bg.toInts()).toEqual(RGBA.fromHex(palette.ui.background).toInts())
      }
    }
    for (const pos of [y, y + 1]) {
      const spans = lines[pos]!.spans
      const painted = spans.filter((s) => s.bg.equals(RGBA.fromHex(color)))
      expect(painted.reduce((n, s) => n + s.width, 0)).toBe(cols - 2)
    }
  }
  try {
    await act(async () => {
      await view.flush()
    })
    expect(frame()).not.toContain('export const radius = 8')
    expect(frame()).toContain('View Diff')
    expect(frame()).not.toMatch(/stage|[\u{f0131}\u{f0132}\u{f0375}]/iu)
    const samples = [
      ['Avatar.tsx', palette.files.added],
      ['Badge.tsx', palette.files.modified],
      ['Icon.tsx', palette.files.unchanged],
      ['LegacyAlert.tsx', palette.files.deleted],
      ['Tag.tsx', palette.files.renamed],
      ['theme.ts', palette.files.modified],
    ] as const
    const initial = view.captureSpans()
    expect(frame().split('\n')[locate('src').y]?.includes('•')).toBe(palette.folders.showDot)
    expect(frame().split('\n')[locate('locales').y]).not.toContain('•')
    expectFolderStyle('src', palette.folders.changed)
    expectFolderStyle('locales', palette.folders.unchanged)
    for (const [name, color] of samples) {
      const span = initial.lines[locate(name).y]!.spans.find((s) => s.text.includes(name))
      expect(span?.fg.toInts()).toEqual(RGBA.fromHex(color).toInts())
      expect(Boolean(span!.attributes & TextAttributes.STRIKETHROUGH)).toBe(
        name === 'LegacyAlert.tsx' && palette.files.strikethroughDeleted
      )
    }
    expect(frame()).toContain('Tag.tsx ← Label.tsx')
    await click('Tag.tsx')
    expect(frame()).toContain('rename from src/components/Label.tsx')
    expect(frame()).toContain('rename to src/components/Tag.tsx')
    await click('Hide Diff')
    const headerY = locate('Files (18)').y
    for (const label of ['notifications  Files (18)', 'feature/notifications', '↻', '?']) {
      expect(locate(label).y).toBe(headerY)
    }
    const refresh = locate('↻')
    expect(locate('?').x - refresh.x).toBe(4)
    await interact(() => mockMouse.click(refresh.x + 2, headerY - 1))
    expect(locate('Refreshed').y).toBe(headerY)
    expect(index()).toBe(before)
    expect(locate('All files').y - locate('Files (18)').y).toBe(3)
    const projectRow = locate('All files').y + 2
    const projectLabel = () => frame().split('\n')[projectRow]!
    expect(projectLabel().trimEnd()).toEndWith('notifications')
    expect(projectLabel().includes('•')).toBe(palette.folders.showDot)
    expect(locate('assets').y - projectRow).toBe(2)
    expect(locate('assets').x - Bun.stringWidth(projectLabel().split('notifications')[0])).toBe(2)
    await interact(() => mockMouse.click(6, projectRow))
    expect(frame()).not.toContain('assets')
    expect(frame()).not.toContain('README.md')
    expect(frame()).toContain('Files (18)')
    await press('RETURN')
    expect(frame()).toContain('assets')
    expect(locate('colors.ts').y - locate('assets').y).toBe(2)
    const fileTop = locate('colors.ts').y
    await click('All files')
    const all = locate('All files 18')
    expect(all.y - locate('All files ▴').y).toBe(2)
    expect(locate('Changed')).toEqual({ x: all.x, y: all.y + 2 })
    expect(frame()).not.toMatch(/staged/i)
    const popupLines = frame().split('\n')
    expect(popupLines[all.y - 1]?.trim()).toBe('╭' + '─'.repeat(14) + '╮')
    expect(popupLines[all.y]?.slice(1, 17)).toBe('│ All files 18 │')
    expect(popupLines[all.y + 2]?.slice(1, 17)).toBe('│ Changed   13 │')
    expect(popupLines[all.y + 3]?.slice(1, 17)).toBe('╰' + '─'.repeat(14) + '╯')
    expect(popupLines[all.y + 1]?.slice(1, 17)).toBe('│' + '▄'.repeat(14) + '│')
    expect(
      view
        .captureSpans()
        .lines[all.y + 1]!.spans.some((s) => s.bg.equals(RGBA.fromHex(palette.popup.active)))
    ).toBe(true)
    expect(frame()).not.toContain('assets')
    await interact(() => mockMouse.click(59, fileTop))
    expect(frame()).not.toContain('All files ▴')
    expect(index()).toBe(before)
    expect(locate('assets').y).toBe(fileTop - 2)
    expect(frame().split('\n')[locate('README.md').y]?.trimEnd()).toEndWith('README.md')
    await click('README.md')
    const selectedName = view
      .captureSpans()
      .lines[locate('README.md').y]!.spans.find((s) => s.text.includes('README.md'))
    expect(selectedName?.fg.toInts()).toEqual(RGBA.fromHex(palette.files.selectedUnchanged).toInts())
    expect(frame()).toContain('Sample project for the Changes panel.')
    expect(frame()).toContain('Hide File')
    expect(frame()).not.toContain('▐')
    await click('notifications.ts')
    const modes = locate('File  Diff  Full Diff')
    expect(frame()).toContain('3 lines')
    expect(frame()).toContain('unchanged lines')
    expect(frame()).not.toContain('audioMessage:')
    await interact(() => mockMouse.click(modes.x, modes.y))
    expect(frame()).toContain('Hide File')
    expect(frame()).toContain('audioMessage:')
    expect(frame()).not.toContain('vibrate: true')
    expect(frame()).toContain('│  export const notificationRules')
    expect(frame()).toContain('/ 246')
    await click('⤢')
    expect(frame()).toContain('/ 246')
    await click('‹ Changes')
    expect(frame()).toContain('/ 246')
    await click('Hide File')
    expect(frame()).toContain('View File')
    await press(' ')
    expect(frame()).toContain('/ 246')
    for (const changed of ['Avatar.tsx', 'LegacyAlert.tsx', 'Tag.tsx', 'Badge.tsx']) {
      await click(changed)
      expect(frame()).toContain('Hide File')
      expect(frame()).toContain('Full Diff')
    }
    await press('3')
    await click('Icon.tsx')
    expect(frame()).toContain('Hide File')
    expect(frame()).not.toContain('Full Diff')
    await click('notifications.ts')
    expect(frame()).toContain('/ 306')
    await press('2')
    await click('Full Diff')
    expect(frame()).toContain('audioMessage:')
    expect(frame()).toContain('−     vibrate: true')
    expect(frame()).toContain('+     priority:')
    expect(frame()).toContain('/ 306')
    await interact(() => mockMouse.click(modes.x + 6, modes.y))
    await press('[')
    expect(frame()).toContain('2 lines')
    await interact(() => mockMouse.click(locate('2 lines').x + 8, modes.y))
    expect(frame()).toContain('3 lines')
    const track = locate('▐')
    expect(track.x).toBe(62)
    expect(frame()).toContain('export const notificationRules')
    expect(frame()).toContain('1–' + (100 - track.y) + ' / 248')
    // Crossing line 100 must not push either diff column or the code sideways.
    const diffColumns = () => [locate('−     sound:').x, locate('+     sound:').x, locate('sound:').x]
    const firstColumns = diffColumns()
    const handle = () =>
      view
        .captureSpans()
        .lines.findIndex((row) =>
          row.spans.some(
            (span) =>
              span.text.includes('▐') &&
              [palette.diff.scrollThumb, palette.ui.accent].some((color) =>
                span.fg.equals(RGBA.fromHex(color))
              )
          )
        )
    expect(handle()).toBe(track.y)
    await interact(() => mockMouse.scroll(22, track.y + 4, 'down'))
    expect(frame()).not.toContain('export const notificationRules')
    await interact(() => mockMouse.click(track.x + 1, 99))
    expect(frame()).toContain('dailyDigest')
    expect(frame()).toContain('248 / 248')
    expect(diffColumns()).toEqual(firstColumns)
    expect(handle()).toBeGreaterThan(track.y)
    await interact(() => mockMouse.drag(track.x, handle(), track.x, track.y))
    expect(frame()).toContain('export const notificationRules')
    expect(diffColumns()).toEqual(firstColumns)
    await press('\x1b[6~') // Page Down
    expect(frame()).not.toContain('export const notificationRules')
    expect(handle()).toBeGreaterThan(track.y)
    await click('⤢')
    expect(frame()).toContain('notifications/src/settings/notifications.ts')
    expect(frame()).not.toContain('export const notificationRules')
    await press('1')
    expect(frame()).toContain('/ 246')
    expect(frame()).not.toContain('export const notificationRules')
    await press('3')
    expect(frame()).toContain('/ 306')
    await press('2')
    expect(frame()).toContain('3 lines')
    expect(frame()).toContain('/ 248')
    await click('‹ Changes')
    await press('\x1b[5~') // Page Up
    expect(frame()).toContain('export const notificationRules')
    await click('defaults.ts')
    expect(frame()).not.toContain('▐')
    const title = locate('src/settings/defaults.ts')
    const code = locate('export const defaultTimeout')
    expect(code.y - title.y).toBe(3)
    expect(frame().split('\n')[code.y]).toMatch(/^ +1 │  export const defaultTimeout/)
    const titleSpans = view.captureSpans().lines[title.y]!.spans
    expect(titleSpans.find((s) => s.text.includes('src/settings/'))?.fg.toInts()).toEqual(
      RGBA.fromHex(palette.ui.secondary).toInts()
    )
    expect(
      titleSpans.find((s) => s.text.includes('defaults.ts'))!.attributes & TextAttributes.BOLD
    ).toBeTruthy()
    const expand = locate('⤢')
    await interact(() => mockMouse.moveTo(expand.x, expand.y - 1))
    expect(frame()).toContain('Expand')
    expect(locate('⤢')).toEqual(expand)
    await interact(() => mockMouse.click(expand.x, expand.y - 1))
    expect(frame()).toContain('‹ Changes')
    await click('‹ Changes')
    const close = locate('×')
    await interact(() => mockMouse.click(close.x, close.y + 1))
    expect(frame()).toContain('View File')
    await click('README.md')
    await press(' ')
    expect(index()).toBe(before)
    expect(frame()).toContain('View File')
    await click('All files')
    await interact(() => mockMouse.click(all.x, all.y + 1))
    expect(frame()).toContain('Changed ▾')
    expect(frame()).toContain('Changes (13)')
    expect(frame()).not.toContain('Icon.tsx')
    expect(frame()).toContain('Tag.tsx ← Label.tsx')
    expect(frame()).not.toContain('README.md')
    expect(frame()).toContain('colors.ts')
    await press('f')
    expect(frame()).toContain('All files ▾')
    expect(frame()).toContain('README.md')
    await click('theme.ts')
    await press('f')
    expect(frame()).toContain('export const radius = 8')
    expect(frame()).not.toContain('defaults.ts')
    await press('f')
    expect(frame()).toContain('defaults.ts')
    expect(frame()).toContain('export const radius = 8')
    await click('Hide Diff')
    await interact(() => mockMouse.moveTo(8, locate('assets').y))
    expectHighlight(locate('assets').y, palette.ui.hover)
    expectFolderStyle('assets', palette.folders.changed)
    expect(locate('components').x).toBeGreaterThan(locate('src').x)
    expect(locate('theme.ts').x).toBeGreaterThan(locate('components').x)
    expect(frame()).not.toContain('src/components')
    await click('components')
    expect(frame().split('\n')[locate('components').y]?.includes('•')).toBe(palette.folders.showDot)
    expectFolderStyle('components', palette.folders.changed)
    expect(frame()).not.toContain('theme.ts')
    expect(frame()).toContain('useReminder.ts')
    await press(' ')
    expect(frame()).toContain('theme.ts')
    expect(index()).toBe(before)
    await click('docs')
    expect(frame()).not.toContain('guide.md')
    await click('theme.ts')
    expect(frame()).toContain('export const radius = 8')
    const diffY = locate('⤢').y
    await click('All files')
    expect(locate('⤢').y).toBe(diffY)
    await press(' ')
    expect(frame()).not.toContain('All files ▴')
    expect(locate('⤢').y).toBe(diffY)
    expect(index()).toBe(before)
    await click('\uf03a')
    expect(frame()).not.toContain('•')
    expect(frame()).toContain('guide.md')
    expect(frame().split('\n')[locate('Badge.tsx').y]).toContain('src/components')
    expect(frame()).toContain('export const radius = 8')
    await click('\uf0e8')
    expect(frame()).not.toContain('guide.md')
    expect(frame()).toContain('export const radius = 8')
    await click('docs')
    await press('v')
    await press('v')
    expect(frame()).toContain('guide.md')
    expect(index()).toBe(before)
    expect(frame()).not.toContain('@@')
    expect(frame()).toContain('Hide Diff')
    await click('Hide Diff')
    expect(frame()).not.toContain('export const radius = 8')
    const firstRow = locate('colors.ts').y
    expect(frame().split('\n')[firstRow]).toMatch(/\+1 +−0  $/)
    await interact(() => mockMouse.moveTo(59, firstRow + 1))
    expectHighlight(firstRow, palette.ui.hover)
    // The former checkbox area opens a read-only preview, including on the row gap.
    await interact(() => mockMouse.click(59, firstRow + 1))
    expectHighlight(firstRow, palette.ui.selection)
    expect(frame()).toContain('Hide Diff')
    await interact(() => view.resize(64, 93))
    expect(locate('colors.ts').y - locate('assets').y).toBe(1)
    expect(frame().split('\n')[locate('assets').y]?.includes('•')).toBe(palette.folders.showDot)
    await interact(() => view.resize(64, 100))
    expect(locate('colors.ts').y - locate('assets').y).toBe(2)
    expect(index()).toBe(before)
    await press(' ')
    expect(frame()).toContain('View Diff')
    await press(' ')
    expect(frame()).toContain('Hide Diff')
    await interact(() => mockMouse.click(63, locate('theme.ts').y))
    expect(frame()).toContain('export const radius = 8')
    expect(frame()).toContain('export const size = 16')
    expect(frame()).not.toMatch(/staged/i)
    await press('s')
    await press('u')
    expect(index()).toBe(before)
    await click('⤢')
    expect(locate('↻').y).toBe(locate('‹ Changes').y)
    expect(frame()).not.toMatch(/stage/i)
    expect(frame()).toContain('+3 −2')
    expect(frame()).not.toContain('Actions')
    await press(' ')
    expect(index()).toBe(before)
    expect(frame()).toContain('Hide Diff')
    expect(frame()).toContain('Hide Diff')
    await click('×')
    expect(frame()).toContain('View Diff')
    const anchor = locate('assets')
    await interact(() => mockMouse.click(locate('?').x + 2, headerY - 1))
    expect(locate('assets')).toEqual(anchor)
    expect(locate('Keyboard shortcuts').x).toBeGreaterThan(30)
    expect(frame()).toContain('Expand preview')
    expect(locate('Toggle preview').y).toBe(locate('Space').y)
    expect(locate('Enter').x).toBe(locate('Space').x)
    expect(locate('Quit').y).toBe(locate(' Q ').y)
    await click('×')
    expect(frame()).not.toContain('Keyboard shortcuts')
    await interact(() => mockMouse.click(locate('?').x - 1, headerY + 1))
    expect(frame()).toContain('Keyboard shortcuts')
    await interact(() => mockMouse.click(anchor.x, anchor.y))
    expect(frame()).not.toContain('Keyboard shortcuts')
    expect(frame()).toContain('colors.ts')
    await click('?')
    await interact(() => view.resize(28, 12))
    expect(frame()).toContain('Toggle preview')
    expect(frame()).toContain('Quit')
    await click('?')
    expect(frame()).not.toContain('Quit')
    expect(index()).toBe(before)
    await interact(() => view.resize(48, 23))
    await click('theme.ts')
    expect(frame()).toContain('⤢')
    await interact(() => view.resize(28, 16))
    expect(frame()).toContain('File  Diff  Full Diff')
    expect(frame()).toContain('…')
    expect(locate('⤢').y).toBe(locate('×').y)
    expect(frame()).toContain('theme.ts')
    await interact(() => view.resize(48, 23))
    await click('Hide Diff')
    await interact(() => view.resize(28, 8))
    expect(locate('↻').y).toBe(locate('notifications  (18)').y)
    await click('All')
    expect(frame()).toContain('Changed')
    expect(frame()).not.toMatch(/staged/i)
    await click('All ▴')
    expect(frame()).not.toContain('Changed')
    await interact(() => mockMouse.click(24, locate('theme.ts').y))
    expect(frame()).toContain('‹ Changes')
    expect(frame()).not.toMatch(/stage/i)
    expect(index()).toBe(before)
    await click('‹ Changes')
    await click('All')
    await press('ARROW_DOWN')
    await press('RETURN')
    expect(frame()).toContain('Changed ▾')
    expect(index()).toBe(before)
    await press('TAB')
    expect(frame()).toContain('All ▾')
    for (let i = 0; i < 113; i++) {
      writeFileSync(dir + '/src/settings/pref-' + String(i).padStart(3, '0') + '.ts', 'export {}\n')
    }
    await interact(() => view.resize(64, 93))
    await press('r')
    await press('HOME')
    expect(frame()).toContain('Files (131)')
    await click('All files')
    expect(frame()).toContain('│ Changed   126 │')
    await click('All files')
    expect(locate('guide.md').y - locate('colors.ts').y).toBe(2)
    await press('END')
    expect(projectLabel().trimEnd()).toEndWith('notifications')
    await press('HOME')
    await press('v')
    expect(projectLabel().trimEnd()).not.toEndWith('notifications')
    expect(locate('guide.md').y - locate('colors.ts').y).toBe(1)
    await press('END')
    await click('sound.ts')
    expect(frame()).toContain('export const sound')
    await interact(async () => {
      mockInput.pressEscape()
      // A lone Escape is disambiguated from the beginning of a terminal sequence.
      await Bun.sleep(100)
    })
    expect(frame()).toContain('View Diff')
    expect(index()).toBe(before)
    await press('q')
    expect(closed).toBe(true)
  } finally {
    await act(async () => {
      await view.dispose()
    })
    rmSync(dir, { recursive: true, force: true })
    rmdirSync(dirname(dir))
  }
})
