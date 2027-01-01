import { realpathSync } from 'node:fs'
import { basename, relative } from 'node:path'
import type { ReviewSource, WorkingTree } from '../core/review'
import { commonDirectory, listWorktrees, root, pollSnapshot, preview } from './git.mjs'
import { clean } from '../core/diff'
import { readImage } from './image'

export function openRepository(directory?: string, initialPath?: string): ReviewSource {
  const dir = root(directory)
  const common = commonDirectory(dir)
  const prefix = relative(dir, realpathSync(directory ?? process.cwd()))
  return repositorySource(dir, common, prefix, initialPath)
}

function repositorySource(dir: string, common: string, prefix = '', initialPath?: string): ReviewSource {
  const expanded = new Set<string>()
  for (const target of [prefix + '/', initialPath ?? '']) {
    for (let i = target.indexOf('/'); i > 0; i = target.indexOf('/', i + 1))
      expanded.add(target.slice(0, i + 1))
  }
  let version: string | undefined
  return {
    projectName: basename(dir) || dir,
    launchPath: prefix ? prefix + '/' : undefined,
    worktrees: {
      current: dir,
      // Keep the picker usable after a linked worktree is removed externally.
      list: () => listWorktrees(common),
      open(path) {
        const target = listWorktrees(common).find((w) => w.path === path)
        if (!target || target.unavailable || root(path) !== path || commonDirectory(path) !== common)
          throw Error('Worktree unavailable')
        return repositorySource(path, common)
      },
    },
    snapshot() {
      version = undefined
      const next = pollSnapshot(dir, undefined, expanded)
      version = next.version
      return next.tree
    },
    expandIgnored(path) {
      expanded.add(path)
      return this.snapshot()
    },
    preview: (file, mode, context) => preview(dir, file, mode, context),
    image: (file, previous) => readImage(dir, file, previous),
    subscribe(refresh) {
      // Keep Git subprocesses off the TUI thread. Only one scan may be in flight.
      const worker = new Worker(new URL('./poll.ts', import.meta.url), { smol: true })
      let stopped = false
      let timer: ReturnType<typeof setTimeout>
      worker.onerror = () => {
        // A host without Worker support can still run the synchronous adapter.
        if (!stopped) {
          worker.terminate()
          function fallback() {
            if (stopped) return
            refresh()
            timer = setTimeout(fallback, 2000)
          }
          fallback()
        }
      }
      function scan() {
        const previous = version
        worker.onmessage = ({ data }: MessageEvent<{ version?: string; tree?: WorkingTree; error?: string }>) => {
          if (stopped) return
          // A manual refresh may have overtaken this scan.
          if (version === previous) {
            if (data.error !== undefined) {
              version = undefined
              refresh({ branch: '', rows: [], allFiles: [], error: clean(data.error) })
            } else if (data.tree) {
              version = data.version
              refresh(data.tree)
            }
          }
          if (!stopped) timer = setTimeout(scan, 2000)
        }
        worker.postMessage({ dir, previous, expanded })
      }
      scan()
      return () => {
        stopped = true
        clearTimeout(timer)
        worker.terminate()
      }
    },
  }
}
