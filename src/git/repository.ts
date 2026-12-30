import { realpathSync } from 'node:fs'
import { basename, relative } from 'node:path'
import type { ReviewSource } from '../core/review'
import { commonDirectory, listWorktrees, root, snapshot, preview } from './git.mjs'
import { readImage } from './image'

export function openRepository(directory?: string): ReviewSource {
  const dir = root(directory)
  const common = commonDirectory(dir)
  const prefix = relative(dir, realpathSync(directory ?? process.cwd()))
  return repositorySource(dir, common, prefix)
}

function repositorySource(dir: string, common: string, prefix = ''): ReviewSource {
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
    snapshot: () => snapshot(dir),
    preview: (file, mode, context) => preview(dir, file, mode, context),
    image: (file, previous) => readImage(dir, file, previous),
    subscribe(refresh) {
      const timer = setInterval(refresh, 2000)
      return () => clearInterval(timer)
    },
  }
}
