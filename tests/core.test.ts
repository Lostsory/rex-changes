import { test, expect } from 'bun:test'
import { parseDiff } from '../src/core/diff'
import { changeRows } from '../src/core/tree'
import { readPreview, readState, type FileChange, type ReviewSource } from '../src/core/review'

test('project root wraps only the tree and keeps the launch folder visible', () => {
  const files: FileChange[] = [{ path: 'src/ui/icons/arrow.svg', state: 'clean', code: '' }]
  const project = { projectName: 'demo', launchPath: 'src/ui/' }
  const entries = changeRows(files, true, new Set(), project)
  expect(entries.map((e) => e.path)).toEqual([
    '',
    'src/',
    'src/ui/',
    'src/ui/icons/',
    'src/ui/icons/arrow.svg',
  ])
  expect(entries[0]).toMatchObject({ label: 'demo', changed: false, depth: 0 })
  expect(entries[2]).toMatchObject({ label: 'ui', depth: 2 })
  expect(changeRows([], true, new Set(), project).map((e) => e.path)).toEqual(['', 'src/', 'src/ui/'])
  expect(changeRows(files, true, new Set(['']), project)).toHaveLength(1)
  expect(changeRows(files, false, new Set(['']), project)).toMatchObject([{ kind: 'file', depth: 0 }])
})

test('compact paths keep siblings distinct and only fold their own descendants', () => {
  const files = ['app/ui/src/按钮.ts', 'app/ui/src/profile.ts', 'app2/logo.svg', 'root.md'].map(
    (path): FileChange => ({
      path,
      code: 'M',
      state: 'changed',
    })
  )
  const folded = new Set(['app/ui/src/'])
  const entries = changeRows(files, true, folded)
  expect(entries[0]).toMatchObject({ label: 'app/ui/src', closed: true, changed: true })
  expect(entries.map((e) => e.path)).toEqual(['app/ui/src/', 'app2/', 'app2/logo.svg', 'root.md'])
  expect(changeRows(files, false, folded).map((e) => e.path)).toEqual(files.map((f) => f.path))
})

test('folder marks reach all ancestors, including both sides of a move, and clear on refresh', () => {
  const clean: FileChange[] = ['src/keep', 'src/clean/a', 'old/keep', 'src2/keep'].map((path) => ({
    path,
    code: '',
    state: 'clean',
  }))
  const marked = (files: FileChange[], folded = new Set<string>()) =>
    changeRows(files, true, folded)
      .filter((e) => e.kind === 'folder' && e.changed)
      .map((e) => e.path)
  for (const code of ['A', 'M', 'D', 'R']) {
    const file: FileChange = {
      path: 'src/nested/deep/x',
      code,
      state: 'changed',
      old: code === 'R' ? 'old/x' : undefined,
    }
    const files = [...clean, file]
    const moved = code === 'R' ? ['old/'] : []
    expect(marked(files)).toEqual(['src/', 'src/nested/deep/', ...moved])
    expect(marked(files, new Set(['src/']))).toEqual(['src/', ...moved])
  }
  expect(marked(clean)).toEqual([])
})

test('paired replacement lines keep line numbers, prefixes, and changed characters', () => {
  const lines = parseDiff([
    '── Removed',
    '--- a/x',
    '+++ b/x',
    '@@ -32,2 +25,2 @@',
    '-size = 8',
    '+size = 9',
    ' context',
    '── New file',
    '@@ -3 +7 @@',
    '--- a',
    '+++ b',
  ])
  expect(lines[2]).toMatchObject({ before: 32, mark: [7, 8] })
  expect(lines[3]).toMatchObject({ after: 25, mark: [7, 8] })
  expect(lines[4]).toMatchObject({ before: 33, after: 26 })
  expect(lines[7]).toMatchObject({ before: 3, body: '-- a' })
  expect(lines[8]).toMatchObject({ after: 7, body: '++ b' })
})

test('review works with a read-only source without a Git checkout or terminal', () => {
  const file: FileChange = { path: 'lib/a.ts', state: 'changed', code: 'M' }
  const clean: FileChange = { path: 'lib/b.ts', state: 'clean', code: '' }
  const source: ReviewSource = {
    snapshot: () => ({ branch: 'demo', rows: [file], allFiles: [file, clean] }),
    preview: (entry) => (entry === file ? ['@@ -1 +1 @@', '-before', '+after'] : ['+literal text']),
  }
  const state = readState(source)
  expect(changeRows(state.allFiles, true, new Set(['lib/']))).toMatchObject([
    { kind: 'folder', changed: true, closed: true },
  ])
  expect(readPreview(source, state.rows[0]).map((line) => line.type)).toEqual(['del', 'add'])
  expect(readPreview(source, clean)).toEqual([{ type: 'context', after: 1, body: '+literal text' }])
})
