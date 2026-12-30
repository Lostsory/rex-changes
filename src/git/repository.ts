import { realpathSync } from 'node:fs'
import { basename, relative } from 'node:path'
import type { ReviewSource } from '../core/review'
import { root, snapshot, preview } from './git.mjs'
import { readImage } from './image'

export function openRepository(directory?: string): ReviewSource {
  const dir = root(directory)
  const prefix = relative(dir, realpathSync(directory ?? process.cwd()))
  return {
    projectName: basename(dir) || dir,
    launchPath: prefix ? prefix + '/' : undefined,
    snapshot: () => snapshot(dir),
    preview: (file, mode, context) => preview(dir, file, mode, context),
    image: (file, previous) => readImage(dir, file, previous),
    subscribe(refresh) {
      const timer = setInterval(refresh, 2000)
      return () => clearInterval(timer)
    },
  }
}
