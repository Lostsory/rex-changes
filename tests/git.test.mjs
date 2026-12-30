import { test, expect, afterEach } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync, renameSync, unlinkSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { snapshot, pollSnapshot, preview, root } from '../src/git/git.mjs'
import { openRepository } from '../src/git/repository'
import { readPreview } from '../src/core/review'

for (const key of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete process.env[key]
let dir
function git(...args) {
  return execFileSync('git', args, {cwd:dir, encoding:'utf8'})
}
const file = name => dir + '/' + name
const write = (name,body) => writeFileSync(file(name),body)
const row = name => snapshot(dir).rows.find(f => f.path === name)
function init(empty=false) {
  dir = mkdtempSync(tmpdir() + '/panel-test-')
  git('init','-q','-b','main')
  for (const [k,v] of Object.entries({'user.email':'a@example.invalid','user.name':'Test',
    'commit.gpgsign':'false','core.hooksPath':'/dev/null'})) git('config',k,v)
  if (!empty) {
    write('a','first\n')
    write('b','second\n')
    git('add','.')
    git('commit','-qm','base')
  }
}
afterEach(() => { if (dir) rmSync(dir,{recursive:true, force:true}); dir = undefined })

test('image bytes follow working tree changes, skip unchanged versions and fall back to HEAD on deletion', async () => {
  init()
  const name = '截图 1.png'
  const original = Buffer.from([137,80,78,71,0,255,1])
  write(name,original)
  git('add',name)
  git('commit','-qm','image')
  const source = openRepository(dir)
  const clean = source.snapshot().allFiles.find(f => f.path === name)
  const image = await source.image(clean)
  expect(image.bytes).toEqual(original)
  expect(await source.image(clean,image.version)).toBeUndefined()
  const changed = Buffer.from([0,255,0,128])
  write(name,changed)
  const current = await source.image(row(name),image.version)
  expect(current.bytes).toEqual(changed)
  expect(await source.image(row(name),current.version)).toBeUndefined()
  unlinkSync(file(name))
  expect((await source.image(row(name))).bytes).toEqual(original)
  symlinkSync(file('a'),file(name))
  await expect(source.image(row(name))).rejects.toThrow()
})

test('all files include clean paths and changes once, with no ignored or unrelated files', () => {
  init()
  mkdirSync(file('src/空 目录'), {recursive:true})
  const nested = openRepository(file('src/空 目录'))
  expect(nested.launchPath).toBe('src/空 目录/')
  expect(nested.snapshot().allFiles.map(f=>f.path)).toEqual(['a','b'])
  const clean = snapshot(dir)
  expect(clean.rows).toEqual([])
  expect(clean.allFiles.map(f=>f.path)).toEqual(['a','b'])
  expect(preview(dir,clean.allFiles[0])).toEqual(['first'])
  write('.git/info/exclude','*.ignored\n')
  write('hidden.ignored','not part of the project')
  write('new.txt','new')
  write('b','second edit')
  const current = snapshot(dir)
  expect(current.allFiles.map(f=>f.path)).toEqual(['a','b','new.txt'])
  expect(current.rows.map(f=>f.path)).toEqual(['b','new.txt'])
  expect(current.allFiles[1]).toBe(current.rows[0])
  expect(git('diff','--cached')).toBe('')
})

test('reviewing modifications leaves the index and worktree untouched', () => {
  init()
  write('a','edited\n'); write('b','another edit\n')
  git('add','b')
  const before = readFileSync(file('.git/index'))
  expect(row('a')).toMatchObject({plus:1,minus:1,state:'changed'})
  expect(preview(dir,row('a'))).toContain('+edited')
  expect(preview(dir,row('b'))).toContain('+another edit')
  expect(readFileSync(file('.git/index'))).toEqual(before)
  expect(readFileSync(file('a'),'utf8')).toBe('edited\n')
  expect(readFileSync(file('b'),'utf8')).toBe('another edit\n')
})
test('literal pathspecs, Chinese, tabs, spacing and newline', () => {
  init()
  for(const p of ['*','a b\t说明.md','x\ny',':(glob)*','--help']) {
    write(p,'hello')
    expect(preview(dir,row(p))).toContain('+hello')
    git('--literal-pathspecs','add','--',p)
    expect(preview(dir,row(p))).toContain('+hello')
  }
})
test('unborn repository and binary files', () => {
  init(true)
  write('x',Buffer.from([0,1,2]))
  expect(row('x').note).toBe('binary')
  git('add','x')
  expect(preview(dir,row('x')).join(' ')).toContain('Binary files')
  write('a','initial\n'); git('add','a'); write('a','latest\n')
  expect(preview(dir,row('a'))).toContain('+latest')
  expect(git('show',':a')).toBe('initial\n')
})
test('mixed changes are reviewed once against HEAD without touching the index', () => {
  init()
  write('a','index\n'); git('add','a'); write('a','working\n')
  const f = row('a')
  expect(f).toMatchObject({plus:1,minus:1})
  const lines = preview(dir,f)
  expect(lines).toContain('-first')
  expect(lines).toContain('+working')
  expect(lines).not.toContain('+index')
  expect(preview(dir,f,'file')).toEqual(['working'])
  expect(git('show',':a')).toBe('index\n')
  write('a','first\n')
  expect(preview(dir,row('a'))).toEqual(['No net changes from HEAD.'])
  expect(readPreview(openRepository(dir),row('a'),'full').at(-1)).toMatchObject({body:'first', after:1})
  expect(git('show',':a')).toBe('index\n')
})
test('staged rename and deleted path', () => {
  init()
  renameSync(file('a'),file('alt'))
  git('add','-A')
  expect(row('alt').old).toBe('a')
  expect(snapshot(dir).allFiles.map(f=>f.path)).toEqual(['alt','b'])
  expect(preview(dir,row('alt'))).toContain('rename to alt')
  expect(readPreview(openRepository(dir),row('alt'),'full').at(-1)).toMatchObject({body:'first', after:1})
  unlinkSync(file('b'))
  expect(preview(dir,row('b'))).toContain('-second')
  expect(preview(dir,row('b'),'file')).toEqual(['File deleted.'])
  expect(readPreview(openRepository(dir),row('b'),'full').at(-1)).toMatchObject({type:'del',body:'second'})
  expect(snapshot(dir).allFiles.map(f=>f.path)).toEqual(['alt','b'])
  git('add','-A')
  expect(preview(dir,row('b'))).toContain('-second')
  write('b','replacement\n')
  const lines = preview(dir,row('b'))
  expect(lines).toContain('-second')
  expect(lines).toContain('+replacement')
  expect(git('diff','--cached','--name-status')).toContain('D\tb')
})

test('file, configurable hunks and full diff agree on two distant changes', () => {
  init()
  const original = Array.from({length: 60}, (_, i) => 'line ' + (i + 1))
  write('a', original.join('\n') + '\n')
  git('add','a')
  git('commit','-qm','long file')
  const current = original.slice()
  current[9] = 'edited'
  current.splice(49, 0, 'inserted')
  write('a', current.join('\n') + '\n')
  const source = openRepository(dir)
  const f = row('a')
  const index = readFileSync(file('.git/index'))
  const plain = readPreview(source, f, 'file')
  expect(plain.map(l=>l.body)).toEqual(current)
  expect(plain.every(l=>l.type==='context' && l.before===undefined)).toBe(true)
  for (const n of [0,1,3,7]) {
    const diff = readPreview(source, f, 'diff', n)
    expect(diff.filter(l=>l.type==='context')).toHaveLength(n * 4)
    expect(diff.filter(l=>l.type==='add').map(l=>l.after)).toEqual([10,50])
    expect(diff.some(l=>l.body==='line 30')).toBe(false)
  }
  const full = readPreview(source, f, 'full')
  expect(full.filter(l=>l.before).map(l=>l.body)).toEqual(original)
  expect(full.filter(l=>l.after).map(l=>l.body)).toEqual(current)
  expect(readFileSync(file('.git/index'))).toEqual(index)
})

test('file preview treats diff-like text literally and never follows a symlink', () => {
  init()
  write('plain', '+literal\n@@ -1 +1 @@\n')
  symlinkSync('plain',file('link'))
  expect(preview(dir,row('link'),'file')).toEqual(['plain'])
  const lines = readPreview(openRepository(dir),row('plain'),'file')
  expect(lines.map(l=>l.body)).toEqual(['+literal','@@ -1 +1 @@'])
  expect(lines.every(l=>l.type==='context')).toBe(true)
})
test('worktrees use their own index', () => {
  init()
  git('worktree','add','-q','-b','topic','tree')
  const tree = root(file('tree'))
  write('tree/a','new')
  git('-C',tree,'add','a')
  expect(preview(tree,snapshot(tree).rows[0])).toContain('+new')
  expect(git('diff','--cached')).toBe('')
  expect(git('-C',tree,'diff','--cached','--name-only')).toBe('a\n')
})

test('worktree picker preserves unusual paths, detached HEAD and independent snapshots', () => {
  init()
  const original = openRepository(dir)
  const trees = original.worktrees
  expect(trees.list()).toEqual([{path: root(dir), branch: 'main', unavailable: false}])
  const name = '链接 worktree\nline'
  git('worktree','add','-q','--detach',name)
  const target = root(file(name))
  const head = git('rev-parse','HEAD').slice(0,8)
  expect(trees.list()).toContainEqual({path: target, branch: 'Detached · ' + head, unavailable: false})
  write('a','main edit\n')
  write(name + '/a','other edit\n')
  const other = trees.open(target)
  const read = source => source.preview(source.snapshot().rows.find(f=>f.path === 'a'),'file',3)
  expect(read(other)).toEqual(['other edit'])
  expect(read(other.worktrees.open(trees.current))).toEqual(['main edit'])
  expect(read(original)).toEqual(['main edit'])
  expect(() => trees.open(file('.git'))).toThrow()
  renameSync(target, file('moved'))
  expect(trees.list().find(item => item.path === target)?.unavailable).toBe(true)
  expect(() => trees.open(target)).toThrow()
  expect(other.worktrees.open(trees.current).snapshot().branch).toBe('main')
})

test('idle scans skip unchanged trees and detect repeated edits with the same diff totals', async () => {
  init()
  write('a', 'alpha\n')
  const first = pollSnapshot(dir)
  expect(pollSnapshot(dir, first.version).tree).toBeUndefined()
  write('new', 'bravo\n')
  renameSync(file('new'), file('a'))
  const second = pollSnapshot(dir, first.version)
  expect(second.tree).toEqual(first.tree)
  expect(second.version).not.toBe(first.version)
  const source = openRepository(dir)
  source.snapshot()
  write('a', 'charlie\nadded\n')
  let stop
  try {
    const next = await new Promise(resolve => { stop = source.subscribe(resolve) })
    expect(next.rows[0].plus).toBe(2)
    expect(source.preview(next.rows[0], 'file', 3)).toEqual(['charlie', 'added'])
  } finally {
    stop?.()
  }
})
