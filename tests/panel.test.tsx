import { test, expect, spyOn } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { act, useState } from 'react'
import { ImageRenderable, RGBA, TextAttributes } from '@opentui/core'
import { ManualClock } from '@opentui/core/testing'
import { testRender } from '@opentui/react/test-utils'
import { Panel } from '../src/tui/panel'
import { findMatches, markMatches } from '../src/tui/find'
import { syntaxInput, syntaxParts } from '../src/tui/syntax'
import { markdownRows } from '../src/tui/markdown'
import { resolveMarkdownLink } from '../src/core/markdownLink'
import { fileIcon, GraphicIcons, Icon, iconPng } from '../src/tui/icons'
import { palette } from '../src/theme/theme'
import { menuEdges } from '../src/tui/menus'
import { prepareImage, previewBounds } from '../src/tui/imagePreview'
import { openRepository } from '../src/git/repository'
import { localPreviewPreference } from '../src/hosts/previewPreference'
import sharp from 'sharp'

test.skipIf(!Bun.which('rex'))('Rex loads Git Changes and keeps existing shortcuts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rex changes config-'))
  try {
    copyFileSync(join(import.meta.dir, '..', 'changes.lua'), join(dir, 'rex_changes.lua'))
    const config = join(dir, 'init.lua')
    writeFileSync(
      config,
      [
        'rex.bind("alt+h", "pane.focus.left")',
        'require("rex_changes"){directory = "/example/rex changes", bun = "/path/to/bun"}',
        'rex.bind("alt+cmd+g", "git_changes")',
      ].join('\n')
    )
    const result = JSON.parse(execFileSync('rex', ['config', 'check', config, '--json'], { encoding: 'utf8' }))
    expect(result.diagnostics).toEqual([])
    expect(result.actions).toMatchObject([{ name: 'git_changes', title: 'Git Changes' }])
    expect(result.bindings).toBe(2)
    const find = 'require("rex_changes"){directory = "/example/rex changes", find = true}'
    const check = () => JSON.parse(execFileSync('rex', ['config', 'check', config, '--json'], { encoding: 'utf8' }))
    const withLocation = find.replace('find = true', 'find = true, copy_location = true')
    writeFileSync(config, withLocation)
    expect(check()).toMatchObject({ bindings: 2, diagnostics: [] })
    writeFileSync(config, 'rex.bind("alt+cmd+c", "existing")\n' + withLocation)
    expect(check().actions.map((a: { name: string }) => a.name)).not.toContain('git_changes_copy_location')
    expect(check()).toMatchObject({ bindings: 2, diagnostics: [] })
    writeFileSync(config, find)
    expect(check()).toMatchObject({ bindings: 1, diagnostics: [] })
    writeFileSync(config, 'rex.bind("cmd+f", "client.find.open")\n' + find)
    expect(check()).toMatchObject({ bindings: 1, diagnostics: [] })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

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
    for (const name of ['folder', 'openFolder', 'folder:ignored', 'openFolder:ignored', 'refresh', 'help', 'columns', 'rows', 'typescript', 'react']) {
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
      <GraphicIcons.Provider value={1}>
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

test('Kitty icons recover on focus, wake, resize and refresh without resetting the preview', async () => {
  const clock = new ManualClock()
  const source = {
    snapshot: () => ({
      branch: 'demo',
      rows: [],
      allFiles: [{ path: 'src/demo.txt', code: '', state: 'clean' as const }],
    }),
    preview: () => Array.from({ length: 80 }, (_, i) => 'Preview ' + i),
  }
  await iconPng('openFolder')
  const view = await testRender(<Panel source={source} onClose={() => {}} />, { width: 80, height: 30, clock })
  const { renderer } = view
  const now = spyOn(Date, 'now')
  async function step(fn: () => void) {
    await act(async () => { fn() })
    await act(async () => { await view.renderOnce() })
  }
  function folder() {
    const queue = renderer.root.getChildren()
    for (const node of queue) {
      if (node instanceof ImageRenderable && node.y === 6) return node
      queue.push(...node.getChildren())
    }
    throw Error('Expected folder image')
  }
  try {
    Object.defineProperty(renderer, 'capabilities', {
      configurable: true, value: { ...renderer.capabilities, image_protocol: 'kitty' },
    })
    await step(() => renderer.emit('capabilities', renderer.capabilities))
    await step(() => view.mockInput.pressKey(' '))
    await step(() => view.mockInput.pressKey('\x1b[6~')) // Page Down
    const preview = view.captureCharFrame().split('\n').find((row) => row.includes('Preview '))
    expect(preview).toBeDefined()
    expect(preview).not.toContain('Preview 0')
    const original = folder()
    await step(() => clock.advance(6000))
    expect(folder()).toBe(original)
    await step(() => renderer.emit('blur'))
    await step(() => clock.advance(8000))
    expect(folder()).toBe(original)
    await step(() => renderer.emit('focus'))
    await step(() => clock.advance(200))
    const focused = folder()
    expect(focused).not.toBe(original)
    expect(focused.source).toBe(original.source)
    await step(() => view.resize(81, 30))
    await step(() => clock.advance(100))
    await step(() => view.resize(80, 30))
    await step(() => clock.advance(100))
    expect(folder()).toBe(focused)
    await step(() => clock.advance(100))
    const resized = folder()
    expect(resized).not.toBe(focused)
    now.mockReturnValue(Date.now() + 60_000)
    await step(() => clock.advance(2200))
    const awake = folder()
    expect(awake).not.toBe(resized)
    await step(() => view.mockInput.pressKey('r'))
    const manual = folder()
    expect(manual).not.toBe(awake)
    await act(async () => { await view.mockMouse.click(73, 1) })
    await step(() => clock.advance(200))
    expect(folder()).not.toBe(manual)
    expect(view.captureCharFrame()).toContain(preview!)
  } finally {
    now.mockRestore()
    await act(async () => { await view.dispose() })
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
    await act(async () => { view.renderer.emit('blur') })
    expect(notify).toBeUndefined()
    await act(async () => { view.renderer.emit('focus') })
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

test('split layout and independent divider ratios survive resize and reopening', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rex split-'))
  const file = { path: 'sample.ts', code: '', state: 'clean' as const }
  const source = {
    snapshot: () => ({ branch: 'test', rows: [], allFiles: [file] }),
    preview: () => Array.from({ length: 80 }, (_, i) => 'content ' + (i + 1)),
  }
  try {
    for (const reopening of [false, true]) {
      const preference = localPreviewPreference(home)
      const view = await testRender(
        <Panel source={source} previewPreference={preference} onClose={() => {}} />,
        { width: 100, height: 36 }
      )
      const frame = () => view.captureCharFrame().split('\n')
      const locate = (label: string) => {
        const rows = frame()
        const y = rows.findIndex((row) => row.includes(label))
        if (y < 0) throw Error('Missing ' + label + '\n' + rows.join('\n'))
        return { x: Bun.stringWidth(rows[y]!.split(label)[0]), y }
      }
      async function interact(fn: () => void | Promise<void>) {
        await act(async () => { await fn() })
        await act(async () => { await view.flush() })
      }
      const click = (label: string) => {
        const { x, y } = locate(label)
        return interact(() => view.mockMouse.click(x, y))
      }
      try {
        await act(async () => { await view.flush() })
        await click('sample.ts')
        if (!reopening) {
          await interact(() => view.mockMouse.drag(10, locate('━━━━━━').y, 10, 17))
          expect(preference.loadRatio('rows')).toBeCloseTo(0.4)
          await click('◫')
          const { x, y } = locate('┃')
          expect(x).toBe(37)
          await interact(() => view.mockMouse.drag(x, y, 44, y + 2))
          expect(preference.loadRatio('columns')).toBeCloseTo(0.45)
        }
        expect(locate('┃').x).toBe(44)
        expect(locate('content 1').x).toBeGreaterThan(44)
        await interact(() => view.mockMouse.scroll(68, 15, 'down'))
        expect(frame().find((row) => row.includes('content'))).toContain('content 2')
        await click('⤢')
        expect(view.captureCharFrame()).not.toContain('┃')
        await click('‹ Changes')
        expect(locate('┃').x).toBe(44)
        await interact(() => view.resize(57, 36))
        expect(locate('┃').x).toBe(28)
        expect(preference.loadRatio('columns')).toBeCloseTo(0.45)
        await interact(() => view.resize(48, 36))
        expect(locate('━━━━━━').y).toBe(17)
        expect(preference.loadLayout()).toBe('columns')
        await interact(() => view.resize(120, 46))
        expect(locate('┃').x).toBe(53)
        await click('⬒')
        expect(locate('━━━━━━').y).toBe(21)
        expect(preference.loadLayout()).toBe('rows')
        await click('◫')
        expect(locate('┃').x).toBe(53)
      } finally {
        await act(async () => { await view.dispose() })
      }
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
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

test('Markdown wraps wide characters and tables, keeping source anchors and literal code', () => {
  const text = [
    '# 指南',
    '',
    '> **提示**和[链接](https://example.com)',
    '',
    '- [x] 完成',
    '  - 第二层',
    '',
    '~~~ts',
    'const value = "**literal**"',
    '~~~',
    '',
    '| 项目 | 状态 | 详情 | 路径 |',
    '| --- | --- | --- | --- |',
    '| 设备 | 在线 | 中文内容自动换行测试 | /home |',
    '',
    '![说明](https://example.com/image)',
  ].join('\n')
  for (const width of [22, 64]) {
    const rows = markdownRows(text, width)
    const lines = rows.map((row) => row.parts.map((p) => p.text).join(''))
    const display = lines.join('\n')
    expect(lines.every((s) => Bun.stringWidth(s) <= width)).toBe(true)
    expect(display).toContain('│ 提示和链接')
    expect(display).toContain('☑ 完成\n  • 第二层')
    expect(display).not.toContain('https://')
    expect(display).toContain('[Image · 说明]')
    expect(display).toContain('在线')
    expect(display.includes('─┼─')).toBe(width === 64)
    expect(rows.find((row) => row.parts.some((p) => p.text.includes('const value')))?.after).toBe(9)
    expect(display.replace(/\n/g, '')).toContain('**literal**')
    expect(rows.find((row) => row.parts.some((p) => p.text.includes('在线')))?.after).toBe(14)
  }
})

test('Markdown preview switches independently of code, in split and expanded views', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rex-markdown-'))
  const preference = localPreviewPreference(home)
  const rows = ['guide.MD', 'app.ts'].map((path) => ({ path, code: 'M', state: 'changed' as const }))
  const source = {
    snapshot: () => ({
      branch: 'main',
      rows,
      allFiles: [{ path: 'readme.markdown', code: '', state: 'clean' as const }, ...rows],
    }),
    preview: (_file: unknown, mode: string) =>
      mode === 'file'
        ? ['# **Overview**', '', '- Entry', ...Array(60).fill('Body')]
        : ['@@ -1 +1 @@', '-before', '+after'],
  }
  const view = await testRender(
    <Panel source={source} previewPreference={preference} onClose={() => {}} />,
    { width: 64, height: 36 }
  )
  const frame = () => view.captureCharFrame()
  async function interact(fn: () => void | Promise<void>) {
    await act(async () => {
      await fn()
    })
    await act(async () => {
      await view.flush()
    })
  }
  const key = (s: string) => interact(() => view.mockInput.pressKey(s))
  const click = (label: string) =>
    interact(() => {
      const lines = frame().split('\n')
      const y = lines.findIndex((s) => s.includes(label))
      return view.mockMouse.click(lines[y]!.indexOf(label), y)
    })
  try {
    await act(async () => {
      await view.flush()
    })
    await click('readme.markdown')
    expect(frame()).toContain('File  Preview')
    expect(frame()).toContain('• Entry')
    expect(frame()).not.toContain('# **Overview**')
    await key('1')
    expect(frame()).toContain('# **Overview**')
    await click('Preview')
    expect(localPreviewPreference(home).loadMarkdown()).toBe('markdown')
    await click('guide.MD')
    expect(frame()).toContain('File  Diff  Full Diff  Preview')
    expect(frame()).toContain('• Entry')
    await key('RETURN')
    await key('3')
    expect(frame()).toContain('+ after')
    expect(preference.load()).toBe('diff')
    await interact(() => view.resize(28, 18))
    expect(frame()).toContain('Full  MD')
    await key('4')
    expect(frame()).toContain('• Entry')
    await interact(() => view.resize(64, 36))
    await click('‹ Changes')
    await click('app.ts')
    expect(frame()).not.toContain('Preview')
    expect(frame()).toContain('3 lines')
    await key('4')
    expect(frame()).toContain('+ after')
    await click('guide.MD')
    expect(frame()).toContain('• Entry')
  } finally {
    await act(async () => {
      await view.dispose()
    })
    rmSync(home, { recursive: true, force: true })
  }
})

test('Markdown links stay in the repository and use only supported destinations', () => {
  const all = ['README.md', 'docs/README.md', 'docs/中文 说明.md', 'src/file.ts'].map((path) => ({
    path,
    state: 'clean' as const,
    code: '',
  }))
  const resolve = (href: string) => resolveMarkdownLink('docs/README.md', href, all)
  expect(resolve('#章节')).toMatchObject({ kind: 'file', file: all[1], fragment: '章节' })
  expect(resolve('/docs/')).toMatchObject({ kind: 'file', file: all[1] })
  expect(resolve('../src/')).toEqual({ kind: 'folder', path: 'src/' })
  expect(resolve('中文%20说明.md?x=42#%E5%9B%BE')).toMatchObject({
    kind: 'file',
    file: all[2],
    fragment: '图',
  })
  expect(resolve('../src/file.ts#L20')).toMatchObject({ kind: 'file', file: all[3], fragment: 'L20' })
  for (const bad of [
    '../../README.md',
    '../%2E%2E/README.md',
    'file:///etc/passwd',
    'javascript:alert(1)',
    '//other.com',
    'missing.md',
    '%zz',
  ])
    expect(resolve(bad).kind).toBe('error')
})

test('Markdown link clicks open or reuse tabs, jump to headings and preserve the source position', async () => {
  const start = { path: 'mobile/README.md', state: 'changed' as const, code: 'M' }
  const target = { path: 'docs/中文 说明.md', state: 'clean' as const, code: '' }
  const opened: string[] = []
  const source = {
    snapshot: () => ({ branch: 'main', rows: [start], allFiles: [start, target] }),
    preview: (file: { path: string }) =>
      file.path === start.path
        ? [
            '# Intro',
            '',
            '中文前缀 [**看文档**](<../docs/中文 说明.md#安装-指南>) 和 [网站](https://example.org/guide)',
            '[同页](#结尾)',
            ...Array(30).fill('body'),
            '',
            '## 结尾',
            ...Array(16).fill('tail'),
          ]
        : [
            '# Destination',
            '',
            ...Array(22).fill('lead'),
            '',
            '## 安装 指南',
            '',
            'target body',
            ...Array(30).fill('end'),
          ],
  }
  const view = await testRender(
    <Panel
      source={source}
      initialPath={start.path}
      onClose={() => {}}
      openWebLink={async (url) => {
        opened.push(url)
        return true
      }}
    />,
    { width: 72, height: 38 }
  )
  const frame = () => view.captureCharFrame().split('\n')
  async function interact(fn: () => void | Promise<void>) {
    await act(async () => {
      await fn()
    })
    await act(async () => {
      await view.flush()
    })
  }
  const key = (s: string) => interact(() => view.mockInput.pressKey(s))
  const hit = (s: string, delta = 0) =>
    interact(() => {
      const y = frame().findIndex((row) => row.includes(s))
      if (y < 0) throw Error('Missing ' + s + ' in ' + frame().join('\n'))
      const row = frame()[y]!
      return view.mockMouse.click(Bun.stringWidth(row.slice(0, row.indexOf(s))) + delta, y)
    })
  try {
    await act(async () => {
      await view.flush()
    })
    await key('f')
    await key(' ')
    await key('4')
    await interact(() => view.mockMouse.scroll(12, 35, 'down'))
    await hit('中文前缀')
    expect(opened).toEqual([])
    await hit('网站', 1)
    expect(opened).toEqual(['https://example.org/guide'])
    await hit('看文档', 3)
    expect(view.captureCharFrame()).toContain('All files')
    expect(view.captureCharFrame()).toContain('安装 指南')
    expect(view.captureCharFrame()).toContain('target body')
    expect(view.captureCharFrame()).not.toContain('lead')
    await hit('README.md ×')
    expect(view.captureCharFrame()).toMatch(/2–\d+ \/ /)
    await hit('看文档')
    expect(
      frame()
        .find((row) => row.includes('⤢'))
        ?.match(/中文 说明.md/g)
    ).toHaveLength(1)
    await key('w')
    await key('RETURN')
    await hit('同页')
    expect(view.captureCharFrame()).toContain('结尾')
    expect(view.captureCharFrame()).not.toContain('Intro')
  } finally {
    await act(async () => {
      await view.dispose()
    })
  }
})

test('file tabs append once, restore independent positions and close without hiding other files', async () => {
  const rows = ['one/src/demo.ts', 'two/src/demo.ts', 'third.ts'].map((path) => ({
    path,
    code: 'M',
    state: 'changed' as const,
  }))
  const source = {
    snapshot: () => ({ branch: 'main', rows, allFiles: rows }),
    preview: (file: { path: string }, mode: string) =>
      mode === 'file'
        ? Array.from({ length: 65 }, (_, i) => file.path + ' line ' + (i + 1))
        : ['@@ -1 +1 @@', '-before', '+after ' + file.path],
  }
  const view = await testRender(<Panel source={source} onClose={() => {}} />, { width: 90, height: 42 })
  const frame = () => view.captureCharFrame().split('\n')
  const header = () => frame().findIndex((row) => row.includes('⤢'))
  const tabs = () => frame()[header()]!
  async function interact(fn: () => void | Promise<void>) {
    await act(async () => {
      await fn()
    })
    await act(async () => {
      await view.flush()
    })
  }
  const key = (s: string) => interact(() => view.mockInput.pressKey(s))
  const click = (s: string, y = frame().findIndex((row) => row.includes(s))) =>
    interact(() => {
      const row = frame()[y]!
      const x = row.indexOf(s)
      if (x < 0) throw Error('Missing ' + s + ' in ' + row)
      return view.mockMouse.click(Bun.stringWidth(row.slice(0, x)), y)
    })
  try {
    await act(async () => {
      await view.flush()
    })
    await click('demo.ts')
    await key('1')
    await interact(() => view.mockMouse.scroll(15, header() + 6, 'down'))
    expect(tabs()).not.toContain('/ 65')
    const status = () => frame().find((row) => row.includes('File  Diff  Full Diff'))
    expect(status()).toMatch(/2–\d+ \/ 65/)
    await click('demo.ts', frame().findIndex((row) => row.includes('two/src')) + 2)
    expect(tabs()).toMatch(/one\/src\/demo.ts.*two\/src\/demo.ts/)
    expect(status()).toMatch(/1–\d+ \/ 65/)
    await key('2')
    await click('third.ts')
    await click('third.ts')
    expect(tabs().match(/third.ts/g)).toHaveLength(1)
    await click('one/src/demo.ts', header())
    expect(status()).toMatch(/2–\d+ \/ 65/)
    expect(view.captureCharFrame()).toContain('one/src/demo.ts line 2')
    await click('×', header())
    expect(tabs()).not.toContain('one/src')
    expect(view.captureCharFrame()).toContain('+ after two/src/demo.ts')
    await interact(() => view.resize(28, 30))
    expect(tabs()).toContain('›')
    const wheel = (direction: 'left' | 'right' | 'up' | 'down', alt = false) =>
      interact(() => view.mockMouse.scroll(9, header(), direction, { modifiers: { alt } }))
    const first = tabs()
    await interact(() => {
      view.renderer.emit('blur')
    })
    await wheel('right')
    expect(tabs()).toEqual(first)
    await interact(() => {
      view.renderer.emit('focus')
    })
    await wheel('right')
    expect(tabs()).not.toEqual(first)
    expect(view.captureCharFrame()).toContain('+ after two/src/demo.ts')
    await wheel('left')
    expect(tabs()).toEqual(first)
    // Rex can forward a horizontal swipe with the Option modifier still set.
    await wheel('right', true)
    expect(tabs()).not.toEqual(first)
    await wheel('left', true)
    expect(tabs()).toEqual(first)
    expect(view.captureCharFrame()).toContain('+ after two/src/demo.ts')
    await wheel('right')
    await click('‹', header())
    expect(tabs()).toEqual(first)
    await wheel('right')
    await wheel('right')
    expect(tabs().match(/×/g)).toHaveLength(1)
    for (let i = 0; i < 5; i++) await wheel('down')
    expect(tabs()).toContain('third.ts')
    expect(tabs()).not.toContain('›')
    expect(view.captureCharFrame()).toContain('+ after two/src/demo.ts')
    await key('r')
    expect(tabs()).toContain('third.ts')
    for (let i = 0; i < 5; i++) await wheel('up')
    expect(tabs()).toEqual(first)
    await click('›', header())
    expect(view.captureCharFrame()).toContain('+ after third.ts')
    await click('‹', header())
    expect(view.captureCharFrame()).toContain('+ after two/src/demo.ts')
    await key('w')
    expect(view.captureCharFrame()).toContain('+ after third.ts')
    await key('w')
    expect(header()).toBe(-1)
  } finally {
    await act(async () => {
      await view.dispose()
    })
  }
})

test('context menus target the clicked tree row or tab and close groups without switching on right-click', async () => {
  const first = { path: 'dir/sub/a name.ts', code: 'M', plus: 1, minus: 1, state: 'changed' as const }
  const second = { path: 'b.ts', code: '', state: 'clean' as const }
  const third = { ...first, path: 'c.ts' }
  const root = '/work/tree example'
  const copied: string[] = []
  const revealed: string[] = []
  const source = {
    projectName: 'example',
    worktrees: { current: root, list: () => [], open: () => { throw Error() } },
    snapshot: () => ({ branch: 'main', rows: [first, third], allFiles: [first, second, third] }),
    preview: (file: typeof first | typeof second) => ['@@ -1 +1 @@', '-old', '+content ' + file.path],
  }
  const view = await testRender(
    <Panel
      source={source}
      onClose={() => {}}
      copyText={async (path) => { copied.push(path); return 'copied' }}
      revealInFinder={async (path) => { revealed.push(path); return true }}
    />,
    { width: 84, height: 36 }
  )
  const frame = () => view.captureCharFrame().split('\n')
  const header = () => frame().findIndex((line) => line.includes('⤢'))
  const tabs = () => frame()[header()]!
  async function interact(fn: () => void | Promise<void>) {
    await act(async () => { await fn() })
    await act(async () => { await view.flush() })
  }
  const click = (label: string, button: 0 | 2 = 0, y = frame().findIndex((s) => s.includes(label))) =>
    interact(() => {
      const line = frame()[y]
      if (!line?.includes(label)) throw Error('Missing ' + label + '\n' + view.captureCharFrame())
      return view.mockMouse.click(Bun.stringWidth(line.slice(0, line.indexOf(label))), y, button)
    })
  const tabMenu = (label: string) => click(label, 2, header())
  const key = (key: string) => interact(() => view.mockInput.pressKey(key))
  try {
    await interact(() => {})
    await click('dir/sub', 2)
    expect(view.captureCharFrame()).not.toContain('Close All')
    await click('Reveal in Finder')
    expect(revealed).toEqual([root + '/dir/sub'])
    await click('a name.ts', 2)
    await click('Copy Relative Path')
    expect(copied).toEqual([first.path])
    expect(header()).toBe(-1)
    await click('example', 2, frame().findIndex((s) => s.trim().endsWith(' example')))
    await key('ARROW_DOWN')
    await key('RETURN')
    expect(copied[1]).toBe(root)
    await click('a name.ts')
    await click('b.ts')
    await click('c.ts')
    await tabMenu('a name.ts')
    await click('Copy Path')
    expect(copied[2]).toBe(root + '/' + first.path)
    expect(view.captureCharFrame()).toContain('content c.ts')
    await tabMenu('a name.ts')
    await click('Close Left') // disabled
    expect(view.captureCharFrame()).toContain('Close All')
    await interact(() => view.mockMouse.click(82, 34))
    expect(view.captureCharFrame()).not.toContain('Close All')
    await tabMenu('b.ts')
    await click('Close Right')
    expect(tabs()).not.toContain('c.ts')
    expect(view.captureCharFrame()).toContain('content b.ts')
    await tabMenu('b.ts')
    await click('Close Left')
    expect(tabs()).not.toContain('a name.ts')
    await click('a name.ts')
    await click('c.ts')
    await tabMenu('a name.ts')
    await click('Close Clean')
    expect(tabs()).toMatch(/a name.ts.*c.ts/)
    expect(tabs()).not.toContain(' b.ts ')
    await tabMenu('a name.ts')
    await click('Close Others')
    expect(tabs()).not.toContain('c.ts')
    expect(view.captureCharFrame()).toContain('content dir/sub/a name.ts')
    await key('m')
    expect(view.captureCharFrame()).toContain('Close All')
    await interact(async () => {
      view.mockInput.pressEscape()
      await Bun.sleep(80)
    })
    expect(view.captureCharFrame()).not.toContain('Close All')
    await click('c.ts')
    await tabMenu('a name.ts')
    await click('Close All')
    expect(header()).toBe(-1)
    await click('c.ts')
    expect(tabs()).not.toContain('a name.ts')
    await tabMenu('c.ts')
    await interact(() => { view.renderer.emit('blur') })
    expect(view.captureCharFrame()).not.toContain('Close All')
    await interact(() => { view.renderer.emit('focus') })
    await interact(() => view.resize(28, 7))
    await click('c.ts', 2)
    await click('Close All')
    expect(view.captureCharFrame()).toContain('All ▾')
  } finally {
    await act(async () => { await view.dispose() })
  }
})

test('All files can expand ignored folders and preview files without marking any changes', async () => {
  const local = { path: 'build/local.txt', code: '', state: 'ignored' as const }
  const snapshot = (loaded = false) => ({
    branch: 'main', rows: [], allFiles: loaded ? [local] : [],
    ignoredFolders: new Map([['build/', loaded]]),
  })
  const source = {
    projectName: 'sample',
    snapshot,
    expandIgnored: (path: string) => snapshot(path === 'build/'),
    preview: () => ['local preview'],
  }
  const view = await testRender(<Panel source={source} onClose={() => {}} />, { width: 68, height: 36 })
  const frame = () => view.captureCharFrame()
  async function interact(fn: () => unknown) {
    await act(async () => { await fn() })
    await act(async () => { await view.flush() })
  }
  const click = (name: string) => interact(() =>
    view.mockMouse.click(8, frame().split('\n').findIndex((line) => line.includes(name))))
  function expectColor(name: string, color: string) {
    const y = frame().split('\n').findIndex((line) => line.includes(name))
    const label = view.captureSpans().lines[y]!.spans.find((span) => span.text.includes(name))
    expect(label?.fg.toInts()).toEqual(RGBA.fromHex(color).toInts())
    expect(label!.attributes & TextAttributes.BOLD).toBe(0)
  }
  try {
    await interact(() => view.flush())
    expect(frame()).toContain('build')
    expectColor('build', palette.folders.ignored)
    expect(frame()).not.toContain('No files')
    expect(frame()).not.toContain('local.txt')
    await click('build')
    expect(frame()).toContain('local.txt')
    expect(frame()).not.toContain('undefined')
    expectColor('build', palette.ui.secondary)
    expectColor('local.txt', palette.files.ignored)
    await click('local.txt')
    expectColor('local.txt', palette.ui.secondary)
    expectColor('build', palette.folders.ignored)
    expect(frame()).toContain('local preview')
    expect(frame()).not.toContain('Full Diff')
    await interact(() => view.mockInput.pressKey('f'))
    expect(frame()).toContain('Working tree clean')
    expect(frame()).not.toContain('local.txt')
    expect(frame()).not.toContain('build')
    await interact(() => view.mockInput.pressKey('f'))
    expect(frame()).toContain('local.txt')
    await click('build')
    expect(frame()).not.toContain('local.txt')
  } finally {
    await act(async () => { await view.dispose() })
  }
})

test('large trees expand one level without moving the clicked folder or the preview', async () => {
  const paths = [
    '.agents/skills/agy/SKILL.md',
    '.agents/skills/review/SKILL.md',
    '.claude/skills/agy',
    'mobile/modules/ios/index.swift',
    ...Array.from({ length: 80 }, (_, i) => 'mobile/file-' + i + '.ts'),
    'README.md',
  ]
  const allFiles = paths.map((path) => ({ path, code: '', state: 'clean' as const }))
  const source = {
    projectName: 'demo-app',
    snapshot: () => ({ branch: 'main', rows: [], allFiles }),
    preview: () => ['preview content'],
  }
  const view = await testRender(<Panel source={source} onClose={() => {}} />, { width: 68, height: 84 })
  const frame = () => view.captureCharFrame()
  const row = (name: string) =>
    frame()
      .split('\n')
      .findIndex((line) => line.includes(name))
  async function interact(fn: () => void | Promise<void>) {
    await act(async () => {
      await fn()
    })
    await act(async () => {
      await view.flush()
    })
  }
  const click = (name: string) => interact(() => view.mockMouse.click(8, row(name)))
  try {
    await act(async () => {
      await view.flush()
    })
    expect(frame()).not.toContain('SKILL.md')
    expect(frame()).not.toContain('file-0.ts')
    const first = row('.agents/skills')
    expect(first).toBe(row('All files') + 4)
    for (const name of ['.agents/skills', '.claude/skills', 'mobile']) {
      const y = row(name)
      expect(y).toBeGreaterThanOrEqual(first)
      await click(name)
      expect(row(name)).toBe(y)
      expect(row(name === 'mobile' ? 'modules/ios' : 'agy')).toBe(y + 2)
      expect(frame()).not.toContain('SKILL.md')
      expect(frame()).not.toContain('index.swift')
      await interact(() => view.mockInput.pressKey(' '))
      expect(row(name)).toBe(y)
      expect(frame()).not.toContain('agy')
      expect(frame()).not.toContain('modules/ios')
    }
    await click('README.md')
    const preview = row('preview content')
    expect(preview).toBeGreaterThan(row('mobile'))
    await interact(() => view.mockMouse.scroll(8, row('mobile'), 'up'))
    expect(frame()).toContain('README.md ×')
    expect(row('preview content')).toBe(preview)
    await click('mobile')
    expect(row('preview content')).toBe(preview)
    expect(row('file-0.ts')).toBe(row('mobile') + 4)
    const fileY = row('file-0.ts')
    await interact(() => view.mockMouse.scroll(8, fileY, 'down'))
    expect(row('file-1.ts')).toBe(fileY)
    expect(frame()).toContain('README.md ×')
    expect(frame()).not.toContain('file-0.ts ×')
    await interact(() => view.mockMouse.scroll(8, fileY, 'up'))
    expect(row('file-0.ts')).toBe(fileY)
    const root = row('All files') + 2
    expect(frame().split('\n')[root]).toContain('demo-app')
    const firstTrack = row('▐')
    const bottom = row('━━━━━━') - 1
    const trackColor = (y: number) => view.captureSpans().lines[y]!.spans
      .find((s) => s.text.includes('▐'))?.fg.toInts()
    expect(firstTrack).toBe(root + 2)
    expect(trackColor(firstTrack)).toEqual(RGBA.fromHex(palette.diff.scrollThumb).toInts())
    expect(trackColor(bottom)).toEqual(RGBA.fromHex(palette.diff.scrollTrack).toInts())
    await interact(() => view.mockMouse.moveTo(67, firstTrack))
    expect(trackColor(firstTrack)).toEqual(RGBA.fromHex(palette.ui.accent).toInts())
    await interact(() => view.mockMouse.drag(67, firstTrack, 67, bottom))
    expect(frame().split('\n')[root]).toContain('demo-app')
    expect(row('file-79.ts')).toBeGreaterThan(root)
    expect(row('file-0.ts')).toBe(-1)
    expect(row('preview content')).toBe(preview)
    expect(frame()).toContain('README.md ×')
    await interact(() => view.mockMouse.click(66, firstTrack))
    expect(row('file-0.ts')).toBe(fileY)
    await click('mobile')
    expect(row('▐')).toBe(-1)
    expect(row('preview content')).toBe(preview)
  } finally {
    await act(async () => {
      await view.dispose()
    })
  }
})

test('focus loss clears hover and ignores wheel events without switching the active preview', async () => {
  const allFiles = Array.from({ length: 50 }, (_, i) => ({
    path: 'file-' + String(i).padStart(2, '0') + '.ts',
    state: 'clean' as const,
    code: '',
  }))
  const source = {
    snapshot: () => ({ branch: 'main', rows: [], allFiles }),
    preview: (file: { path: string }) =>
      Array.from({ length: 80 }, (_, i) => file.path + ' body ' + (i + 1)),
  }
  const view = await testRender(<Panel source={source} onClose={() => {}} />, { width: 64, height: 42 })
  async function interact(fn: () => Promise<void> | void) {
    await act(async () => {
      await fn()
    })
    await act(async () => {
      await view.flush()
    })
  }
  const focus = (on: boolean) =>
    interact(() => {
      // The headless test renderer has no terminal modes to restore on focus.
      view.renderer.emit(on ? 'focus' : 'blur')
    })
  const frame = () => view.captureCharFrame()
  const row = (s: string) =>
    frame()
      .split('\n')
      .findIndex((r) => r.includes(s))
  const hover = () =>
    view
      .captureSpans()
      .lines.some((l) =>
        l.spans.some((s) => s.text.includes('file-01.ts') && s.bg.equals(RGBA.fromHex(palette.ui.hover)))
      )
  try {
    await interact(() => {})
    await interact(() => view.mockInput.pressKey(' '))
    const y = row('file-01.ts')
    const body = row('body 1')
    expect(body).toBeGreaterThan(y)
    await interact(() => view.mockMouse.moveTo(8, y))
    expect(hover()).toBe(true)
    await focus(false)
    expect(hover()).toBe(false)
    const before = frame()
    await interact(() => view.mockMouse.moveTo(10, y))
    await interact(() => view.mockMouse.scroll(8, y, 'down'))
    await interact(() => view.mockMouse.scroll(8, body, 'down'))
    expect(frame()).toBe(before)
    expect(hover()).toBe(false)
    await focus(true)
    expect(hover()).toBe(false)
    await interact(() => view.mockMouse.scroll(8, y, 'down'))
    expect(row('file-02.ts')).toBe(y)
    expect(row('file-00.ts body 1')).toBe(body)
    await interact(() => view.mockMouse.scroll(8, body, 'down'))
    expect(row('file-00.ts body 2')).toBe(body)
    expect(row('file-02.ts')).toBe(y)
    await interact(() => view.mockInput.pressKey('ARROW_DOWN'))
    expect(frame()).toContain('file-01.ts body 1')
  } finally {
    await act(async () => {
      await view.dispose()
    })
  }
})

test('Rex-sized panel: read-only review, filters, preview, diff and resize', async () => {
  const dir = execFileSync('sh', [import.meta.dir + '/../scripts/demo.sh'], { encoding: 'utf8' }).trim()
  const index = () => execFileSync('git', ['-C', dir, 'ls-files', '--stage'], { encoding: 'utf8' })
  const before = index()
  const switches: string[] = []
  const other = join(dirname(dir), 'notifications-main')
  let closed = false
  const view = await testRender(
    <Panel
      source={openRepository(dir + '/src/settings')}
      onWorktreeChange={(path) => switches.push(path)}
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
  function locate(s: string, from = 0) {
    const rows = frame().split('\n')
    const y = rows.findIndex((row, i) => i >= from && row.includes(s))
    if (y < 0) throw Error('Missing ' + s + ' in ' + frame())
    return { x: Bun.stringWidth(rows[y]!.split(s)[0]), y }
  }
  const previewTrack = () => locate('▐', locate('━━━━━━').y + 1)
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
    const bar = rows[y]!.includes('▐') ? '▐ ' : ''
    const fill = cols - 2 - bar.length
    expect(rows[y - 1]).toBe(' ' + '▂'.repeat(fill) + ' ' + bar)
    expect(rows[y + 1]).toBe(' ' + '▆'.repeat(fill) + ' ' + bar)
    for (const line of lines.slice(y - 1, y + 2)) {
      for (const edge of [line.spans[0]!, line.spans.at(-1)!]) {
        expect(edge.bg.toInts()).toEqual(RGBA.fromHex(palette.ui.background).toInts())
      }
    }
    for (const pos of [y, y + 1]) {
      const spans = lines[pos]!.spans
      const painted = spans.filter((s) => s.bg.equals(RGBA.fromHex(color)))
      expect(painted.reduce((n, s) => n + s.width, 0)).toBe(fill)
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
    const headerY = locate('Files (19)').y
    for (const label of ['notifications ▾  Files (19)', 'feature/notifications', '↻', '?']) {
      expect(locate(label).y).toBe(headerY)
    }
    const refresh = locate('↻')
    expect(locate('?').x - refresh.x).toBe(4)
    await interact(() => mockMouse.click(refresh.x + 2, headerY - 1))
    expect(locate('Refreshed').y).toBe(headerY)
    expect(index()).toBe(before)
    expect(locate('All files').y - locate('Files (19)').y).toBe(3)
    const projectRow = locate('All files').y + 2
    const projectLabel = () => frame().split('\n')[projectRow]!
    expect(projectLabel().trimEnd()).toEndWith('notifications')
    expect(projectLabel().includes('•')).toBe(palette.folders.showDot)
    expect(locate('assets').y - projectRow).toBe(2)
    expect(locate('assets').x - Bun.stringWidth(projectLabel().split('notifications')[0])).toBe(2)
    await interact(() => mockMouse.click(6, projectRow))
    expect(frame()).not.toContain('assets')
    expect(frame()).not.toContain('README.md')
    expect(frame()).toContain('Files (19)')
    await press('RETURN')
    expect(frame()).toContain('assets')
    expect(locate('colors.ts').y - locate('assets').y).toBe(2)
    const fileTop = locate('colors.ts').y
    await click('All files')
    const all = locate('All files 19')
    expect(all.y - locate('All files ▴').y).toBe(2)
    expect(locate('Changed')).toEqual({ x: all.x, y: all.y + 2 })
    expect(frame()).not.toMatch(/staged/i)
    const popupLines = frame().split('\n')
    expect(popupLines[all.y - 1]?.slice(1, 17)).toBe('╭' + '─'.repeat(14) + '╮')
    expect(popupLines[all.y]?.slice(1, 17)).toBe('│ All files 19 │')
    expect(popupLines[all.y + 2]?.slice(1, 17)).toBe('│ Changed   15 │')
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
    expect(frame()).toContain('sounds.png')
    await click('package.json')
    const selectedName = view
      .captureSpans()
      .lines[locate('package.json').y]!.spans.find((s) => s.text.includes('package.json'))
    expect(selectedName?.fg.toInts()).toEqual(RGBA.fromHex(palette.files.selectedUnchanged).toInts())
    expect(frame()).toContain('"name": "notifications"')
    expect(frame()).toContain('Hide File')
    expect(locate('▐').y).toBeLessThan(locate('━━━━━━').y)
    expect(frame().split('━━━━━━')[1]).not.toContain('▐')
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
      expect(frame()).toContain(changed === 'Tag.tsx' ? 'Hide Diff' : 'Hide File')
      expect(frame()).toContain('Full Diff')
    }
    await press('3')
    await click('Icon.tsx')
    expect(frame()).toContain('Hide File')
    expect(frame()).not.toContain('Full Diff')
    await click('notifications.ts')
    expect(frame()).toContain('/ 246')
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
    const track = previewTrack()
    expect(track.x).toBe(62)
    expect(frame()).toContain('export const notificationRules')
    expect(frame()).toContain('1–' + (100 - track.y) + ' / 248')
    // Crossing line 100 must not push either diff column or the code sideways.
    const diffColumns = () => [locate('−     sound:').x, locate('+     sound:').x, locate('sound:').x]
    const firstColumns = diffColumns()
    const handle = () =>
      view
        .captureSpans()
        .lines.findIndex((row, i) =>
          i >= track.y && row.spans.some(
            (span) =>
              span.text.includes('▐') &&
              [palette.diff.scrollThumb, palette.ui.accent].some((color) =>
                span.fg.equals(RGBA.fromHex(color))
              )
          )
        )
    expect(handle()).toBe(track.y)
    await interact(() => mockMouse.scroll(22, track.y + 4, 'down'))
    expect(frame()).toContain('2–' + (101 - track.y) + ' / 248')
    expect(frame()).not.toContain('export const notificationRules')
    const divider = locate('━━━━━━').y
    const pointer = spyOn(view.renderer, 'setMousePointer')
    const highlighted = () =>
      view
        .captureSpans()
        .lines[locate('━━━━━━').y]!.spans.some(
          (span) => span.text.includes('━━━━━━') && span.fg.equals(RGBA.fromHex(palette.ui.accent))
        )
    await interact(() => mockMouse.moveTo(2, divider))
    expect(highlighted()).toBe(true)
    await interact(() => mockMouse.drag(2, divider, 16, divider - 8))
    expect(locate('━━━━━━').y).toBe(divider - 8)
    expect(previewTrack().y).toBe(track.y - 8)
    expect(frame()).toContain('2–' + (109 - track.y) + ' / 248')
    await interact(() => mockMouse.drag(63, divider - 8, 63, divider))
    expect(previewTrack().y).toBe(track.y)
    await interact(() => mockMouse.moveTo(12, track.y + 1))
    expect(highlighted()).toBe(false)
    expect(pointer).not.toHaveBeenCalled()
    pointer.mockRestore()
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
    expect(frame().split('\n')[locate('‹ Changes').y]).toContain('notifications.ts')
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
    expect(frame().split('━━━━━━')[1]).not.toContain('▐')
    const title = locate('⤢')
    const code = locate('export const defaultTimeout')
    expect(code.y - title.y).toBe(4)
    expect(frame().split('\n')[code.y]).toMatch(/^ +1 │  export const defaultTimeout/)
    const titleSpans = view.captureSpans().lines[title.y]!.spans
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
    const close = { x: expand.x + 4, y: expand.y }
    await interact(() => mockMouse.click(close.x, close.y + 1))
    expect(frame()).toContain('View File')
    await click('package.json')
    await press(' ')
    expect(index()).toBe(before)
    expect(frame()).toContain('View File')
    await click('All files')
    await interact(() => mockMouse.click(all.x, all.y + 1))
    expect(frame()).toContain('Changed ▾')
    expect(frame()).toContain('Changes (15)')
    expect(frame()).not.toContain('Icon.tsx')
    expect(frame()).toContain('Tag.tsx ← Label.tsx')
    expect(frame()).not.toContain('package.json')
    expect(frame()).toContain('README.md')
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
    expect(locate('colors.ts').y - locate('assets').y).toBe(2)
    expect(frame().split('\n')[locate('assets').y]?.includes('•')).toBe(palette.folders.showDot)
    await interact(() => view.resize(64, 100))
    expect(locate('colors.ts').y - locate('assets').y).toBe(2)
    expect(index()).toBe(before)
    await press(' ')
    expect(frame()).toContain('View Diff')
    await press(' ')
    expect(frame()).toContain('Hide Diff')
    await interact(() => mockMouse.click(63, locate('theme.ts').y))
    expect(frame()).not.toContain('export const radius = 8')
    await interact(() => mockMouse.click(61, locate('theme.ts').y))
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
    await interact(() => mockMouse.click(locate('⤢').x + 4, locate('⤢').y))
    expect(frame()).toContain('View Diff')
    const anchor = locate('assets')
    await interact(() => mockMouse.click(locate('?').x + 2, headerY - 1))
    expect(locate('assets')).toEqual(anchor)
    expect(locate('Keyboard shortcuts').x).toBeGreaterThan(30)
    expect(frame()).toContain('Expand preview')
    expect(locate('Toggle preview').y).toBe(locate('Space').y)
    expect(locate('Enter').x).toBe(locate('Space').x)
    expect(locate('Copy location').y).toBe(locate('⌥⌘C').y)
    expect(locate('Context menu').y).toBe(locate(' M ').y)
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
    await interact(() => mockMouse.drag(12, locate('━━━━━━').y, 12, 0))
    expect(locate('━━━━━━').y).toBe(6)
    await interact(() => mockMouse.drag(12, locate('━━━━━━').y, 12, 15))
    expect(locate('━━━━━━').y).toBe(9)
    await interact(() => view.resize(48, 23))
    expect(locate('━━━━━━').y).toBe(13)
    await click('Hide Diff')
    await interact(() => view.resize(28, 8))
    expect(locate('↻').y).toBe(locate('notifications ▾  (19)').y)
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
    expect(frame()).toContain('Files (132)')
    await click('All files')
    expect(frame()).toContain('│ Changed   128 │')
    await click('All files')
    expect(locate('guide.md').y - locate('colors.ts').y).toBe(6)
    await press('END')
    expect(projectLabel().trimEnd()).toEndWith('notifications')
    await press('HOME')
    await press('v')
    expect(projectLabel().trimEnd()).not.toEndWith('notifications')
    expect(locate('guide.md').y - locate('colors.ts').y).toBe(4)
    await press('END')
    await click('sound.ts')
    expect(frame()).toContain('export const sound')
    await interact(async () => {
      mockInput.pressEscape()
      // A lone Escape is disambiguated from the beginning of a terminal sequence.
      await Bun.sleep(100)
    })
    expect(frame()).toContain('View Diff')
    await press('f')
    await click('sound.ts')
    await click('notifications ▾')
    const firstBranch = locate('✓ feature/notifications').y
    expect(firstBranch - locate('Worktrees').y).toBe(2)
    const secondBranch = locate('notifications-main').y - 1
    expect(secondBranch - firstBranch).toBe(4)
    function expectItemPadding(y: number, color: string) {
      const { lines } = view.captureSpans()
      const edge = (row: number) => lines[row]!.spans.find((s) => s.text.includes('▄'))!
      const top = edge(y - 1)
      const bottom = edge(y + 2)
      expect(top.fg.equals(RGBA.fromHex(color))).toBe(true)
      expect(bottom.bg.equals(RGBA.fromHex(color))).toBe(true)
      expect(top.bg.equals(RGBA.fromHex(palette.popup.background))).toBe(true)
      expect(bottom.fg.equals(RGBA.fromHex(palette.popup.background))).toBe(true)
    }
    expectItemPadding(firstBranch, palette.popup.active)
    await interact(() => mockMouse.moveTo(8, secondBranch))
    expectItemPadding(secondBranch, palette.ui.buttonHover)
    await interact(() => mockMouse.click(8, secondBranch + 2))
    expect(switches).toHaveLength(1)
    expect(switches[0]).toEndWith('/notifications-main')
    expect(frame()).toContain('notifications-main ▾  Changes (1)')
    expect(frame()).not.toContain('sound.ts')
    await click('defaults.ts')
    expect(frame()).toContain('defaultTimeout = 5000')
    await press('t')
    expect(frame()).toContain('✓ main')
    await press('ARROW_UP')
    await press('RETURN')
    expect(switches).toHaveLength(2)
    expect(frame()).toContain('notifications ▾  Changes (128)')
    expect(frame()).not.toContain('defaultTimeout = 5000')
    await interact(() => view.resize(28, 7))
    await press('t')
    expect(frame()).toContain('1 / 2')
    await interact(() => mockMouse.scroll(5, 3, 'down'))
    expect(frame()).toContain('2 / 2')
    // Losing a target between listing and activation must not unload the current checkout.
    rmSync(other, { recursive: true })
    await press('RETURN')
    expect(frame()).toContain('Unavailable')
    await interact(() => mockMouse.click(0, 0))
    expect(frame()).not.toContain('Worktrees')
    expect(switches).toHaveLength(2)
    expect(index()).toBe(before)
    await press('q')
    expect(closed).toBe(true)
  } finally {
    await act(async () => {
      await view.dispose()
    })
    rmSync(dir, { recursive: true, force: true })
    rmSync(other, { recursive: true, force: true })
    rmdirSync(dirname(dir))
  }
}, 15000)

test('image previews fit the pane, preserve original dimensions and grow on expansion', async () => {
  const terminal = { width: 100, height: 40 }
  const pixels = { width: 1600, height: 1280 }
  const small = previewBounds({ width: 50, height: 8 }, terminal, pixels)
  expect(small).toEqual({ width: 768, height: 256 })
  expect(previewBounds({ width: 51, height: 9 }, terminal, pixels)).toEqual(small)
  const large = previewBounds(terminal, terminal, pixels)
  expect(previewBounds(terminal, terminal, { width: 4000, height: 3000 }))
    .toEqual({ width: 2048, height: 2048 })
  const png = await sharp({ create: { width: 1200, height: 800, channels: 4, background: '#274e87' } })
    .png().toBuffer()
  const preview = await prepareImage(png, small)
  expect(preview.info).toContain('1200×800')
  expect(await sharp(preview.data).metadata()).toMatchObject({ width: 384, height: 256 })
  const expanded = await prepareImage(png, large)
  expect(await sharp(expanded.data).metadata()).toMatchObject({ width: 1200, height: 800 })
})

test('image tabs render local Markdown targets, SVG source, binary diffs and broken files', async () => {
  const doc = { path: 'notes.md', state: 'clean' as const, code: '' }
  const shot = { path: 'shot.png', state: 'changed' as const, code: 'M', note: 'binary' }
  const icon = { ...doc, path: 'icon.svg' }
  const invalid = { ...doc, path: 'bad.png' }
  const png = await sharp({ create: { width: 80, height: 120, channels: 4, background: '#274e87' } })
    .png()
    .toBuffer()
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="25" height="25"><rect width="5" height="25"/></svg>'
  const source = {
    snapshot: () => ({ branch: 'main', allFiles: [doc, shot, icon, invalid], rows: [shot] }),
    preview: (file: { path: string }) =>
      file.path === doc.path
        ? ['![截图](shot.png)']
        : file.path === icon.path
        ? [svg]
        : ['Binary files differ'],
    image: async (file: { path: string }, previous?: string) =>
      previous === file.path
        ? undefined
        : {
            version: file.path,
            bytes: file.path === shot.path ? png : Buffer.from(file.path === icon.path ? svg : 'bad'),
          },
  }
  const view = await testRender(<Panel source={source} initialPath={doc.path} onClose={() => {}} />, {
    width: 80,
    height: 42,
  })
  const frame = () => view.captureCharFrame()
  async function interact(fn: () => void | Promise<void>) {
    await act(async () => {
      await fn()
    })
    await act(async () => {
      await view.flush()
    })
  }
  const key = (s: string) => interact(() => view.mockInput.pressKey(s))
  const hit = (s: string) =>
    interact(() => {
      const lines = frame().split('\n')
      const y = lines.findIndex((line) => line.includes(s))
      if (y < 0) throw Error('Missing ' + s + ' in ' + frame())
      const row = lines[y]!
      return view.mockMouse.click(Bun.stringWidth(row.slice(0, row.indexOf(s))) + 1, y)
    })
  async function waitFor(label: string) {
    for (let i = 0; i < 60 && !frame().includes(label); i++) await interact(() => Bun.sleep(15))
    expect(frame()).toContain(label)
  }
  async function rendered() {
    const node = view.renderer.root.findDescendantById('file-image')
    if (!(node instanceof ImageRenderable)) throw Error('Missing image')
    await node.loadPromise
    expect(node.fit).toBe('fit')
    expect(node.image).toBeTruthy()
    return node.image!
  }
  try {
    await interact(() => {})
    await key(' ')
    await hit('Image ·')
    await waitFor('80×120')
    expect(frame()).toContain('Diff  Image')
    expect((await rendered()).height).toBe(120)
    const dividerY = () =>
      frame()
        .split('\n')
        .findIndex((row) => row.includes('━━━━━━'))
    const originalY = dividerY()
    const imageHeight = () => view.renderer.root.findDescendantById('file-image')!.height
    const before = imageHeight()
    await interact(() => view.mockMouse.drag(40, originalY, 40, originalY - 5))
    expect(dividerY()).toBe(originalY - 5)
    expect(imageHeight()).toBe(before + 5)
    await key('RETURN')
    expect(dividerY()).toBe(-1)
    expect(frame()).not.toContain('All files')
    expect((await rendered()).width).toBe(80)
    await key('RETURN')
    expect(dividerY()).toBe(originalY - 5)
    await key('2')
    expect(frame()).toContain('Binary files differ')
    await key('4')
    await waitFor('80×120')
    await hit('icon.svg')
    await waitFor('25×25')
    expect(dividerY()).toBe(originalY - 5)
    expect(frame()).toContain('File  Image')
    expect((await rendered()).width).toBeGreaterThan(25)
    await key('1')
    expect(frame()).toContain('<svg')
    await hit('bad.png')
    await waitFor('Image unavailable')
    expect(view.renderer.root.findDescendantById('file-image')).toBeFalsy()
    await hit('shot.png')
    await waitFor('80×120')
    expect((await rendered()).height).toBe(120)
  } finally {
    await act(async () => {
      await view.dispose()
    })
  }
})

test('preview selection copies only on a keypress and excludes gutters across modes', async () => {
  const file = { path: 'docs/guide.md', state: 'changed' as const, code: 'M' }
  const copied: string[] = []
  let closed = false
  let opened = false
  const view = await testRender(
    <Panel
      source={{
        snapshot: () => ({ branch: 'main', rows: [file], allFiles: [file] }),
        preview: (_, mode) => mode === 'file'
          ? ['first line', '', '  last line', '', '[中文链接](https://example.org)']
          : ['@@ -40 +24,3 @@', '-old value', '+new value', '+middle', '+last value'],
      }}
      initialPath={file.path}
      copyText={async (text) => {
        copied.push(text)
        return 'copied'
      }}
      openWebLink={async () => (opened = true)}
      onClose={() => { closed = true }}
    />,
    { width: 76, height: 38, exitOnCtrlC: false }
  )
  async function interact(fn: () => void | Promise<void>) {
    await act(async () => { await fn() })
    await act(async () => { await view.flush() })
  }
  function at(text: string, delta = 0): [number, number] {
    const frame = view.captureCharFrame().split('\n')
    const y = frame.findIndex((s) => s.includes(text))
    if (y < 0) throw Error('Missing ' + text + ' in ' + frame.join('\n'))
    const row = frame[y]!
    return [Bun.stringWidth(row.slice(0, row.indexOf(text))) + delta, y]
  }
  const key = (name: string, ctrl = false) => interact(() => view.mockInput.pressKey(name, { ctrl }))
  const location = () => key('\x1b[99;11u')
  try {
    await interact(() => view.flush())
    await key(' ')
    await key('1')
    await interact(() => view.mockMouse.click(...at('first line', 2)))
    await location()
    expect(view.captureCharFrame()).toContain('Select preview text')
    await key('c')
    await interact(() => view.mockMouse.drag(...at('last line', 3), ...at('first line')))
    expect(copied).toEqual([])
    expect(view.captureCharFrame()).toContain('C · Copy')
    await key('c')
    expect(copied).toEqual(['first line\n\n  last'])
    expect(view.captureCharFrame()).toContain('Copied')
    await location()
    expect(copied.pop()).toBe('docs/guide.md:1-3')
    expect(view.captureCharFrame()).toContain('Location copied')
    await key('2')
    await key('c')
    expect(copied).toHaveLength(1)
    await interact(() => view.mockMouse.drag(...at('old value'), ...at('new value', 8)))
    await key('c', true)
    expect(closed).toBe(false)
    expect(copied[1]).toBe('old value\nnew value')
    await location()
    expect(copied.pop()).toBe('docs/guide.md:24')
    await interact(() => view.mockMouse.drag(...at('old value'), ...at('old value', 4)))
    await location()
    expect(copied.pop()).toBe('docs/guide.md:40')
    await interact(() => view.mockMouse.drag(...at('new value'), ...at('last value', 4)))
    await location()
    expect(copied.pop()).toBe('docs/guide.md:24-26')
    await key('3')
    await interact(() => view.mockMouse.drag(...at('new value', 4), ...at('new value', 8)))
    await key('c')
    expect(copied[2]).toBe('value')
    await location()
    expect(copied.pop()).toBe('docs/guide.md:24')
    await key('4')
    await interact(() => view.mockMouse.drag(...at('中文链接'), ...at('中文链接', 7)))
    await key('c')
    expect(copied[3]).toBe('中文链接')
    await location()
    expect(copied.pop()).toBe('docs/guide.md:5')
    expect(opened).toBe(false)
    await interact(async () => {
      view.mockInput.pressEscape()
      await Bun.sleep(80)
    })
    await key('c')
    expect(copied).toHaveLength(4)
    expect(view.captureCharFrame()).toContain('中文链接')
    await key('1')
    await key('f', true)
    await interact(() => view.mockMouse.drag(...at('first line'), ...at('first line', 4)))
    expect(copied).toHaveLength(4)
    await key('c')
    expect(copied[4]).toBe('first')
    expect(view.captureCharFrame()).toContain('Search in preview')
    await interact(() => view.mockMouse.click(...at('Search in preview')))
    await interact(() => view.mockInput.typeText('line'))
    expect(view.captureCharFrame()).toContain('1/2')
    await interact(() => view.mockMouse.drag(...at('last line'), ...at('last line', 8)))
    await key('c')
    await key('c', true)
    await location()
    expect(copied.slice(5)).toEqual(['last line', 'last line', 'docs/guide.md:3'])
    expect(view.captureCharFrame()).toContain('1/2')
    await key('f', true)
    const findRow = () => view.captureCharFrame().split('\n').find((row) => row.includes('↑') && row.includes('↓'))
    expect(findRow()).toMatch(/last line +1\/1/)
    await key('f', true)
    expect(findRow()).toMatch(/last line +1\/1/)
    await interact(() => view.mockMouse.drag(...at('first line'), ...at('first line', 4)))
    await key('\x1b[102;9u') // Super+F
    expect(findRow()).toMatch(/first +1\/1/)
    await key('c')
    expect(copied).toHaveLength(8)
    expect(findRow()).toMatch(/ c +No matches/)
    await interact(async () => {
      view.mockInput.pressEscape()
      await Bun.sleep(80)
    })
    await key('c', true)
    expect(closed).toBe(true)
  } finally {
    await act(async () => { await view.dispose() })
  }
})

test('syntax highlighting preserves text, selection and both levels of diff backgrounds', async () => {
  const file = { path: 'app.ts', state: 'changed' as const, code: 'M' }
  const before = 'const title = "🍊旧值"'
  const after = 'const title = "🍊新值"'
  const copied: string[] = []
  const view = await testRender(
    <Panel
      source={{
        snapshot: () => ({ branch: 'main', rows: [file], allFiles: [file] }),
        preview: (_, mode) => mode === 'file'
          ? ['/* note', 'continued */', after, 'const count = 42']
          : ['@@ -1,2 +1,2 @@', '-' + before, '+' + after, ' const count = 42'],
      }}
      initialPath={file.path}
      onClose={() => {}}
      copyText={async (text) => {
        copied.push(text)
        return 'copied'
      }}
    />,
    { width: 80, height: 38 }
  )
  async function interact(fn: () => unknown) {
    await act(async () => { await fn() })
    await act(async () => { await view.flush() })
  }
  const rows = () => view.captureCharFrame().split('\n')
  const y = (line: string) => rows().findIndex((r) => r.includes(line))
  function spans(line: string) {
    return view.captureSpans().lines[y(line)]?.spans ?? []
  }
  function hasColor(line: string, token: string, color: string) {
    return spans(line).some((s) => s.text.includes(token) && s.fg.equals(RGBA.fromHex(color)))
  }
  try {
    await interact(() => view.flush())
    await interact(() => view.mockInput.pressKey(' '))
    for (const mode of ['1', '2', '3']) {
      await interact(() => view.mockInput.pressKey(mode))
      const original = view.captureCharFrame()
      for (let i = 0; i < 80 && !hasColor(after, 'const', palette.syntax.keyword); i++)
        await interact(() => Bun.sleep(15))
      expect(view.captureCharFrame()).toBe(original)
      expect(hasColor(after, 'const', palette.syntax.keyword)).toBe(true)
      expect(hasColor(after, '🍊', palette.syntax.string)).toBe(true)
      expect(hasColor('count =', '42', palette.syntax.literal)).toBe(true)
      if (mode === '1') {
        expect(hasColor('continued', 'continued', palette.syntax.comment)).toBe(true)
      } else {
        expect(hasColor(before, 'const', palette.syntax.keyword)).toBe(true)
        for (const [line, word, base, mark] of [
          [before, '旧', palette.diff.removedLine, palette.diff.removedHighlight],
          [after, '新', palette.diff.addedLine, palette.diff.addedHighlight],
        ]) {
          expect(spans(line).some((s) => s.text === word && s.bg.equals(RGBA.fromHex(mark)))).toBe(true)
          expect(spans(line).some((s) => s.text === 'const' && s.bg.equals(RGBA.fromHex(base)))).toBe(true)
        }
      }
    }
    const row = y(after)
    const x = rows()[row]!.indexOf(after)
    await interact(() => view.mockMouse.drag(x, row, x + Bun.stringWidth(after) - 1, row))
    await interact(() => view.mockInput.pressKey('c'))
    expect(copied).toEqual([after])
  } finally {
    await act(async () => { await view.dispose() })
  }
})

test('syntax input is bounded, uses allowlisted grammars and respects wrapped Markdown fences', () => {
  const line = { type: 'context' as const, body: 'const value = "🍊"' }
  expect(syntaxInput('file.unknown', [line])).toEqual([])
  expect(syntaxInput('app.ts', Array(12001).fill(line))).toEqual([])
  expect(syntaxInput('app.ts', Array(70).fill({ ...line, body: 'a'.repeat(4096) }))).toEqual([])
  for (const [file, lang] of [['View.swift', 'swift'], ['Main.kt', 'kotlin'], ['UI.tsx', 'tsx'], ['Makefile', 'makefile']])
    expect(syntaxInput(file, [line])[0]?.language).toBe(lang)
  const rows = markdownRows('text\n\n```ts\n' + line.body + '\n```\n\n```constructor\nplain\n```', 11)
  const input = syntaxInput('doc.md', rows)
  expect(input.map((r) => r.body).join('')).toBe(line.body)
  expect(input[1]).toMatchObject({ language: 'typescript', wrapped: true })
  const parts = syntaxParts('llo world', [[0, 5, 'string']], 2)
  expect(parts[0]).toMatchObject({ text: 'llo', fg: palette.syntax.string })
  expect(parts.map((p) => p.text).join('')).toBe('llo world')
})

test('find matches literal text, wrapped Markdown and styled spans without changing content', () => {
  const markdown = markdownRows('prefix **hello**中文 again HELLO中文', 11)
  const result = findMatches(markdown, 'hello中文')
  expect(result.total).toBe(2)
  const parts = markdown.flatMap((row, i) => markMatches(row.parts, result.highlights(i, 0)))
  expect(parts.filter((p) => p.bg === palette.find.current).map((p) => p.text).join('')).toBe('hello中文')
  expect(parts.filter((p) => p.bg === palette.find.other).map((p) => p.text).join('')).toBe('HELLO中文')
  const lines = [{ type: 'context' as const, body: '🍊a.*[a.*[' }]
  const literal = findMatches(lines, 'a.*[')
  expect(literal.total).toBe(2)
  expect(literal.locate(1)).toEqual({ row: 0, start: 6 })
  expect(markMatches([{ text: 'a.*[' }], literal.highlights(0, 1), 6)).toEqual([
    { text: 'a.*[', bg: palette.find.current, fg: palette.find.currentText },
  ])
  expect(findMatches([{ type: 'hunk', body: 'ignored' }], 'ignored').total).toBe(0)
})

test('search indexes dense results across gaps and skips diff headers', () => {
  const row = { type: 'context' as const, body: 'ab AB' }
  const rows = [
    { type: 'meta' as const, body: 'ab' },
    ...Array(50000).fill(row),
    { type: 'hunk' as const, body: 'ab' },
    { type: 'context' as const, body: 'none' },
    { type: 'del' as const, body: '🍊ab' },
  ]
  const found = findMatches(rows, 'ab')
  expect(found.total).toBe(100001)
  expect(found.locate(0)).toEqual({ row: 1, start: 0 })
  expect(found.locate(99999)).toEqual({ row: 50000, start: 3 })
  expect(found.locate(100000)).toEqual({ row: 50003, start: 2 })
  expect(found.highlights(50001, 99999)).toBeUndefined()
  expect(found.highlights(50000, 99999)).toEqual([
    { start: 0, end: 2, active: false },
    { start: 3, end: 5, active: true },
  ])
})

test('long preview lines scroll in cells with a fixed gutter and selectable text', async () => {
  const file = { path: 'long.txt', code: 'M', state: 'changed' as const }
  const long = 'abcSTART' + '文字'.repeat(21) + 'tailEND'
  const copied: string[] = []
  const view = await testRender(
    <Panel
      source={{
        snapshot: () => ({ branch: 'main', rows: [file], allFiles: [file] }),
        preview: (_, mode) => mode === 'file'
          ? [long, 'abcSTART' + '.'.repeat(84) + 'tailEND']
          : ['@@ -1 +1 @@', '-old', '+' + long, ...Array(30).fill(' short')],
      }}
      initialPath={file.path}
      copyText={async (text) => { copied.push(text); return 'copied' }}
      onClose={() => {}}
    />,
    { width: 54, height: 24, exitOnCtrlC: false }
  )
  const { mockInput: keys, mockMouse: mouse } = view
  const rows = () => view.captureCharFrame().split('\n')
  const track = () => rows().findLastIndex((line) => line.includes('▂▂'))
  async function interact(fn: () => unknown) {
    await act(async () => { await fn() })
    await act(async () => { await view.flush() })
  }
  try {
    await interact(() => view.flush())
    await interact(() => keys.pressEnter())
    await interact(() => keys.pressKey('1'))
    const y = rows().findIndex((s) => s.includes('abcSTART'))
    const gutter = rows()[y]!.split('abcSTART')[0]!
    expect(gutter).toContain('│')
    expect(track()).toBe(23)
    expect(rows()[track()]!.indexOf('▂')).toBe(gutter.length)
    const trackColors = () => view.captureSpans().lines[track()]!.spans
      .filter((span) => span.text.includes('▂')).map((span) => span.fg.toInts())
    const color = (hex: string) => RGBA.fromHex(hex).toInts()
    expect(trackColors()).toEqual([color(palette.diff.scrollThumb), color(palette.diff.scrollTrack)])
    await interact(() => mouse.moveTo(gutter.length + 2, track()))
    expect(trackColors()[0]).toEqual(color(palette.ui.accent))
    await interact(() => mouse.scroll(20, y, 'right'))
    expect(rows()[y]!.startsWith(gutter + 'START')).toBe(true)
    await interact(() => mouse.scroll(20, y, 'left'))
    expect(rows()[y]!.startsWith(gutter + 'abcSTART')).toBe(true)
    await interact(() => mouse.drag(gutter.length + 2, track(), 52, track()))
    expect(trackColors()[0]).toEqual(color(palette.diff.scrollTrack))
    expect(rows()[y]!).toContain('tailEND')
    expect(rows()[y + 1]!).toContain('tailEND')
    expect(rows()[y]!.startsWith(gutter)).toBe(true)
    const end = (row: string) => Bun.stringWidth(row.slice(0, row.indexOf('tailEND')))
    const x = end(rows()[y]!)
    expect(x).toBe(end(rows()[y + 1]!))
    await interact(() => keys.pressArrow('right'))
    expect(end(rows()[y]!)).toBe(x)
    await interact(() => mouse.drag(x, y, x + 6, y))
    await interact(() => keys.pressKey('c'))
    expect(copied).toEqual(['tailEND'])
    await interact(() => mouse.click(gutter.length, track()))
    expect(rows()[y]!).toContain('abcSTART')
    await interact(() => mouse.scroll(20, y, 'down', { modifiers: { shift: true } }))
    expect(rows()[y]!.startsWith(gutter + 'START')).toBe(true)
    await interact(() => view.resize(115, 24))
    expect(track()).toBe(-1)
    expect(rows()[y]!).toContain(long)
    await interact(() => view.resize(54, 24))
    for (const mode of ['2', '3']) {
      await interact(() => keys.pressKey(mode))
      expect(track()).toBe(23)
      expect(rows()[y]!).toContain('▐')
      await interact(() => mouse.click(50, track()))
      expect(rows()[y + 1]!).toMatch(/\+ .*tailEND/)
      await interact(() => mouse.click(10, track()))
      expect(rows()[y + 1]!).toContain('+ abcSTART')
    }
  } finally {
    await act(async () => { await view.dispose() })
  }
})

test('find in a preview jumps across the viewport, wraps, and keeps typing out of shortcuts', async () => {
  const file = { path: 'demo.ts', code: 'M', state: 'changed' as const }
  const long = '中文'.repeat(55) + 'Qfc.tail'
  let closed = false
  const view = await testRender(
    <Panel
      source={{
        snapshot: () => ({ branch: 'main', rows: [file], allFiles: [file] }),
        preview: (_, mode) => mode === 'file'
          ? ['file only']
          : ['@@ -1,40 +1,40 @@', '-qfc.head', '+qfc.head', ...Array(34).fill(' line'), ' ' + long],
      }}
      initialPath={file.path}
      onClose={() => { closed = true }}
    />,
    { width: 64, height: 32, exitOnCtrlC: false }
  )
  const { mockInput: keys } = view
  const frame = () => view.captureCharFrame()
  async function actOn(fn: () => unknown) {
    await act(async () => { await fn() })
    await act(async () => { await view.flush() })
  }
  try {
    await actOn(() => view.flush())
    await actOn(() => keys.pressKey(' '))
    const modeRow = () => frame().split('\n').findIndex((line) => line.includes('Full Diff'))
    const before = modeRow()
    expect(before).toBeGreaterThan(0)
    await actOn(() => keys.pressKey('f', { ctrl: true }))
    expect(modeRow()).toBe(before)
    const findRow = frame().split('\n').findIndex((line) => line.includes('Search in preview'))
    expect(findRow).toBeGreaterThan(before)
    expect(frame().split('\n')[findRow]!.indexOf('Search in preview')).toBeGreaterThan(24)
    function clickFind(label: string) {
      const rows = frame().split('\n')
      const y = rows.findIndex((row) => row.includes('↑') && row.includes('↓'))
      const row = rows[y]!
      return actOn(() => view.mockMouse.click(Bun.stringWidth(row.slice(0, row.lastIndexOf(label))), y))
    }
    await actOn(() => keys.typeText('qfc.'))
    expect(frame()).toContain('1/3')
    expect(closed).toBe(false)
    await actOn(() => keys.pressArrow('up'))
    expect(frame()).toContain('3/3')
    expect(frame()).toContain('Qfc.tail')
    expect(view.captureSpans().lines.some((row) => row.spans.some((s) =>
      s.text.includes('Qfc') && s.bg.equals(RGBA.fromHex(palette.find.current))
    ))).toBe(true)
    await actOn(() => keys.pressEnter())
    expect(frame()).toContain('1/3')
    expect(frame()).toContain('qfc.head')
    await clickFind('↓')
    expect(frame()).toContain('2/3')
    await actOn(() => keys.pressKey('f', { ctrl: true }))
    expect(frame()).toContain('2/3')
    await clickFind('↑')
    expect(frame()).toContain('1/3')
    await actOn(() => keys.pressKey('f', { ctrl: true }))
    await actOn(() => keys.typeText('missing'))
    expect(frame()).toContain('No matches')
    await actOn(async () => { keys.pressEscape(); await Bun.sleep(80) })
    expect(frame()).toContain('Full Diff')
    await actOn(() => keys.pressKey('1'))
    await actOn(() => keys.pressEnter())
    await actOn(() => keys.pressKey('/'))
    await actOn(() => keys.typeText('only'))
    expect(frame()).toContain('1/1')
    expect(frame()).toContain('file only')
    expect(modeRow()).toBeGreaterThan(0)
    await actOn(() => view.resize(28, 18))
    expect(frame()).toContain('file only')
    expect(frame()).toMatch(/only +1\/1 +↑ +↓ +×/)
    await clickFind('×')
    expect(frame()).not.toContain('↑')
    expect(frame()).toContain('file only')
    expect(closed).toBe(false)
  } finally {
    await act(async () => { await view.dispose() })
  }
})
