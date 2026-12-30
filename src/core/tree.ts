import type { FileChange, ReviewSource, WorkingTree } from './review'

type Directory = {
  path: string
  children: Map<string, Directory>
  files: FileChange[]
}

export type Entry =
  | { kind: 'file'; path: string; depth: number; file: FileChange }
  | { kind: 'folder'; path: string; depth: number; label: string; closed: boolean; changed: boolean; ignored?: boolean }

export function changeRows(
  files: FileChange[],
  tree: boolean,
  folded: Set<string>,
  { projectName, launchPath }: Pick<ReviewSource, 'projectName' | 'launchPath'> = {},
  ignoredFolders?: WorkingTree['ignoredFolders']
): Entry[] {
  const leaf = (file: FileChange, depth: number): Entry => ({
    kind: 'file',
    file,
    depth,
    path: file.path,
  })
  if (!tree) return files.map((f) => leaf(f, 0))

  const entries: Entry[] = []
  // The empty path is the worktree root. Git paths are always nonempty and relative to it.
  if (projectName) {
    const closed = folded.has('')
    entries.push({
      kind: 'folder',
      path: '',
      depth: 0,
      label: projectName,
      closed,
      changed: files.some((file) => file.state === 'changed'),
    })
    if (closed) return entries
  }

  const changedFolders = new Set<string>()
  function markParents(path: string) {
    for (let i = path.indexOf('/'); i !== -1; i = path.indexOf('/', i + 1)) {
      changedFolders.add(path.slice(0, i + 1))
    }
  }

  const root: Directory = { path: '', children: new Map(), files: [] }
  function parentDirectory(path: string) {
    let parent = root
    for (const part of path.split('/').slice(0, -1)) {
      let child = parent.children.get(part)
      if (!child) {
        child = { path: parent.path + part + '/', children: new Map(), files: [] }
        parent.children.set(part, child)
      }
      parent = child
    }
    return parent
  }
  for (const file of files) {
    if (file.state === 'changed') {
      markParents(file.path)
      // A move also affects the original directory if it is still visible.
      if (file.old) markParents(file.old)
    }
    parentDirectory(file.path).files.push(file)
  }
  // Keep collapsed ignored directories in the tree without inventing file rows.
  if (ignoredFolders) for (const path of ignoredFolders.keys()) parentDirectory(path)
  // The current directory can be empty.
  if (launchPath) parentDirectory(launchPath)

  function visit(parent: Directory, depth: number) {
    const children = [...parent.children.values()]
    if (ignoredFolders?.size) children.sort((a, b) => a.path.localeCompare(b.path))
    for (let dir of children) {
      const changed = changedFolders.has(dir.path)
      // Compact single-child paths without merging across a collapsed folder.
      while (
        !dir.files.length &&
        dir.children.size === 1 &&
        !ignoredFolders?.has(dir.path) &&
        !folded.has(dir.path) &&
        !launchPath?.startsWith(dir.path)
      ) {
        const child = dir.children.values().next().value!
        if (ignoredFolders?.has(child.path)) break
        dir = child
      }
      const loaded = ignoredFolders?.get(dir.path)
      const closed = loaded === false || folded.has(dir.path)
      const label = dir.path.slice(parent.path.length, -1)
      entries.push({ kind: 'folder', path: dir.path, depth, label, closed, changed, ignored: loaded !== undefined })
      if (!closed) visit(dir, depth + 1)
    }
    for (const file of parent.files) entries.push(leaf(file, depth))
  }
  visit(root, projectName ? 1 : 0)
  return entries
}
