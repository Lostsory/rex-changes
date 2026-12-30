import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync } from 'node:fs'
import { dirname, relative } from 'node:path'

const diffFlags = ['--no-ext-diff', '--no-textconv', '--no-color', '--find-renames']
const maxPreview = 2 * 1024 * 1024
const maxGitOutput = 32 * 1024 * 1024

function git(cwd, args, noIndex = false) {
  const r = spawnSync('git', ['--no-pager', '--no-optional-locks', '--literal-pathspecs', '-c', 'core.quotePath=false', ...args],
    { cwd, encoding: 'utf8', maxBuffer: maxGitOutput, stdio: ['ignore', 'pipe', 'pipe'] })
  if (r.error) throw r.error
  if (r.status !== 0 && !(noIndex && r.status === 1)) throw Error(r.stderr.trim() || 'Git command failed')
  return r.stdout
}

export function root(dir = process.cwd()) {
  return git(dir, ['rev-parse', '--show-toplevel']).replace(/\n$/, '')
}

export function commonDirectory(dir) {
  return realpathSync(git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']).replace(/\n$/, ''))
}

export function listWorktrees(common) {
  // NUL-delimited records preserve whitespace even for paths containing newlines.
  const result = []
  for (const record of git(common, ['worktree', 'list', '--porcelain', '-z']).split('\0\0')) {
    const fields = record.split('\0')
    if (!fields[0].startsWith('worktree ') || fields.includes('bare')) continue
    const path = fields[0].slice('worktree '.length)
    const branch = fields.find(f => f.startsWith('branch '))?.slice(7).replace(/^refs\/heads\//, '')
    const head = fields.find(f => f.startsWith('HEAD '))?.slice(5, 13)
    result.push({
      path, branch: branch ?? ('Detached · ' + (head ?? 'HEAD')),
      unavailable: fields.some(f => f === 'prunable' || f.startsWith('prunable ')),
    })
  }
  return result
}

// Porcelain v2 uses NUL records so tabs, spaces and newlines in names are preserved.
function status(raw) {
  const records = raw.split('\0')
  const files = new Map()
  const ignored = new Set()
  let branch, oid
  for (let i = 0; i < records.length; i++) {
    const rec = records[i]
    if (rec.startsWith('# branch.head ')) branch = rec.slice(14)
    if (rec.startsWith('# branch.oid ')) oid = rec.slice(13)
    if (rec.startsWith('! ')) {
      ignored.add(rec.slice(2))
      continue
    }
    const fields = { '1': 8, '2': 9, '?': 1, u: 10 }[rec[0]]
    if (!fields) continue
    const parts = rec.split(' ')
    const path = parts.slice(fields).join(' ')
    const old = rec[0] === '2' ? records[++i] : undefined
    const xy = rec[0] === '?' ? '.?' : parts[1]
    const previous = files.get(path)
    const conflict = rec[0] === 'u'
    // The same name can have a staged deletion and a new untracked file.
    files.set(path, { path, old: old ?? previous?.old, xy: previous ? previous.xy[0] + xy[1] : xy,
      conflict, oid })
  }
  if (branch === '(detached)') branch = oid.slice(0, 8)
  return { branch, oid, files, ignored }
}

function numstat(dir) {
  const records = git(dir, ['diff', ...diffFlags, '--numstat', '-z', 'HEAD', '--']).split('\0')
  const stats = new Map()
  for (let i = 0; i < records.length - 1; i++) {
    const rec = records[i], a = rec.indexOf('\t'), b = rec.indexOf('\t', a + 1)
    let path = rec.slice(b + 1)
    if (!path) { i++; path = records[++i] } // rename: empty path, old name, new name
    stats.set(path, rec.startsWith('-') ? { note: 'binary' }
      : { plus: Number(rec.slice(0, a)), minus: Number(rec.slice(a + 1, b)) })
  }
  return stats
}

function newStats(path) {
  try {
    const st = lstatSync(path)
    if (st.isSymbolicLink()) return { plus: 1, minus: 0 }
    if (!st.isFile() || st.size > maxPreview) return { note: 'large' }
    const buf = readFileSync(path)
    if (buf.subarray(0, 8000).includes(0)) return { note: 'binary' }
    let plus = buf.length && buf.at(-1) !== 10 ? 1 : 0
    for (const b of buf) if (b === 10) plus++
    return { plus, minus: 0 }
  } catch { return { note: '—' } }
}

export function snapshot(dir) {
  return pollSnapshot(dir).tree
}

// Porcelain alone cannot distinguish two edits to the same dirty file.
// Hash the raw records before sorting, diffing or reading untracked contents.
export function pollSnapshot(dir, previous, expanded = new Set()) {
  const raw = git(dir, ['status','--porcelain=v2','--branch','--no-ahead-behind',
    '--untracked-files=all','--ignored=matching','--renames','-z'])
  const { branch, oid, files, ignored } = status(raw)
  const index = git(dir, ['ls-files', '--cached', '-z'])
  const hash = createHash('sha256').update(raw).update('\0').update(index)
  // Git reports a matching ignored directory once, with a trailing slash.
  // Iterate only the directories the user has opened, never a recursive walk.
  const ignoredFolders = new Map()
  for (const path of ignored) {
    if (!path.endsWith('/')) continue
    ignoredFolders.set(path, false)
    if (!expanded.has(path)) continue
    const name = dir + '/' + path.slice(0, -1)
    try {
      // Do not follow a directory replaced with a symlink since the last scan.
      if (relative(realpathSync(dir), realpathSync(name)) !== path.slice(0, -1)) continue
      const children = readdirSync(name, { withFileTypes: true })
      ignoredFolders.set(path, true)
      hash.update('dir:' + path + '\0')
      for (const child of children) {
        if (child.name.toLowerCase() === '.git') continue
        const item = path + child.name + (child.isDirectory() ? '/' : '')
        ignored.add(item)
        hash.update(item + '\0')
      }
    } catch {
      // An inaccessible or disappearing ignored directory must not hide Git changes.
    }
  }
  function track(path) {
    try {
      const st = lstatSync(dir + '/' + path, { bigint: true })
      hash.update(`|${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`)
    } catch (e) { hash.update('|' + e.code) }
  }
  for (const path of files.keys()) track(path)
  for (const path of ignored) if (!path.endsWith('/')) track(path)
  const version = hash.digest('hex')
  if (version === previous) return { version }
  const rows = [...files.values()]
  const stats = oid !== '(initial)' && rows.some(f => f.xy !== '.?') ? numstat(dir) : new Map()
  for (const f of rows) {
    f.state = 'changed'
    f.code = f.conflict ? 'U' : f.old ? 'R' : f.xy.includes('?') ? 'A' : f.xy.replaceAll('.', '')[0]
    const stat = f.conflict ? { note: 'conflict' }
      : f.xy === '.?' || oid === '(initial)' ? newStats(dir + '/' + f.path)
      : f.xy.endsWith('?') ? { note: 'replaced' }
      : stats.get(f.path) || { plus: 0, minus: 0 }
    Object.assign(f, stat)
  }
  rows.sort((a,b) => a.path.localeCompare(b.path))
  // Status includes untracked and deleted paths. Merge the index without
  // stat-ing every file or counting unchanged entries in the diff totals.
  const all = new Map(files)
  for (const path of index.split('\0')) {
    if (!path || all.has(path)) continue
    all.set(path, { path, code: '', state: 'clean' })
  }
  for (const path of ignored) {
    if (!path.endsWith('/') && !all.has(path)) all.set(path, { path, code: '', state: 'ignored' })
  }
  const allFiles = [...all.values()].sort((a,b) => a.path.localeCompare(b.path))
  return { version, tree: { branch, rows, allFiles, ignoredFolders } }
}

function textLines(text) {
  if (text.includes('\0')) return ['Binary file.']
  if (!text) return ['Empty file.']
  return text.replace(/\r?\n$/, '').split(/\r?\n/).map(line => line.slice(0,4096))
}

function workingFile(dir, path) {
  const name = dir + '/' + path
  try {
    // A deleted directory could have been replaced by a symlink.
    const parent = relative(realpathSync(dir), realpathSync(dirname(name)))
    if (parent === '..' || parent.startsWith('../')) return ['Preview unavailable.']
    const st = lstatSync(name)
    if (st.isSymbolicLink()) return [readlinkSync(name)]
    if (!st.isFile()) return ['Preview unavailable.']
    if (st.size > maxPreview) return ['File exceeds 2 MiB.']
    return textLines(readFileSync(name, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return ['File deleted.']
    throw error
  }
}

export function preview(dir, f, mode = 'diff', context = 3) {
  if (f.state === 'ignored') return workingFile(dir, f.path)
  if (f.state === 'clean') {
    // Read just the selected blob. A tracked symlink shows its target path,
    // never the contents of the destination.
    const object = ':' + f.path
    if (git(dir, ['cat-file','-t',object]).trim() !== 'blob') return ['Preview unavailable.']
    if (Number(git(dir, ['cat-file','-s',object])) > maxPreview) return ['File exceeds 2 MiB.']
    return textLines(git(dir, ['cat-file','blob',object]))
  }
  if (mode === 'file') return workingFile(dir, f.path)
  // Even an empty context line occupies a byte, so this covers every hunk that fits.
  const padding = mode === 'full' ? maxGitOutput : Math.max(0, Math.trunc(context))
  const flags = [...diffFlags, '--unified=' + padding, '--inter-hunk-context=0']
  const paths = f.old ? [f.old, f.path] : [f.path]
  const lines = []
  function section(name, text) {
    if (name) lines.push('── ' + name)
    const body = text.replace(/\n$/, '').split('\n').filter(s => !s.startsWith('diff --git ') && !s.startsWith('index '))
    const limit = mode === 'full' ? body.length : 5000
    for (const line of body.slice(0, limit)) lines.push(line.slice(0, 4096))
    if (body.length > limit) lines.push('… Preview limited to 5,000 lines')
  }
  if (f.conflict) {
    section('Conflict', git(dir, ['diff', ...flags, '--', f.path]))
  } else if (f.xy[1] === '?' || f.oid === '(initial)') {
    if (f.oid !== '(initial)' && f.xy[0] === 'D')
      section('Removed', git(dir, ['diff', ...flags, 'HEAD', '--', ...paths]))
    const name = dir + '/' + f.path
    const st = lstatSync(name)
    if (st.isSymbolicLink()) section('New symlink', '@@ -0,0 +1 @@\n+' + readlinkSync(name))
    else if (!st.isFile() || st.size > maxPreview) section('New file', 'Preview unavailable for this file.')
    else section('New file', git(dir, ['diff', ...flags, '--no-index','--','/dev/null', f.path], true))
  } else {
    // Use the same baseline as numstat, including edits made after git add.
    const diff = git(dir, ['diff', ...flags, 'HEAD', '--', ...paths])
    section('', diff || 'No net changes from HEAD.')
  }
  return lines
}
