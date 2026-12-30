import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import type { SplitLayout } from '../tui/layout'
import type { DisplayMode } from '../tui/preview'
import type { PreviewMode } from '../core/review'

export function localPreviewPreference(stateHome = process.env.XDG_STATE_HOME) {
  const base = stateHome && isAbsolute(stateHome) ? stateHome : join(homedir(), '.local', 'state')
  const dir = join(base, 'rex-changes')
  const path = join(dir, 'preview-mode')
  const markdown = join(dir, 'markdown-preview')
  function read(path: string) {
    try {
      return readFileSync(path, 'utf8').trim()
    } catch {
      return undefined
    }
  }
  function write(path: string, mode: string) {
    // Separate panes can update the same preference. Publish only complete writes.
    const temp = path + '.' + crypto.randomUUID()
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeFileSync(temp, mode + '\n', { flag: 'wx', mode: 0o600 })
      renameSync(temp, path)
      return true
    } catch {
      try {
        unlinkSync(temp)
      } catch {}
      return false
    }
  }
  return {
    loadLayout(): SplitLayout {
      return read(join(dir, 'preview-layout')) === 'columns' ? 'columns' : 'rows'
    },
    saveLayout(layout: SplitLayout) {
      return write(join(dir, 'preview-layout'), layout)
    },
    loadRatio(layout: SplitLayout) {
      const ratio = Number(read(join(dir, 'preview-' + layout)))
      return ratio > 0 && ratio < 1 ? ratio : undefined
    },
    saveRatio(layout: SplitLayout, ratio: number) {
      return write(join(dir, 'preview-' + layout), String(ratio))
    },
    load(): PreviewMode {
      const mode = read(path)
      return mode === 'file' || mode === 'full' ? mode : 'diff'
    },
    save(mode: PreviewMode) {
      return write(path, mode)
    },
    loadMarkdown(): DisplayMode | undefined {
      const mode = read(markdown)
      if (mode === 'markdown' || mode === 'file' || mode === 'diff' || mode === 'full') return mode
    },
    saveMarkdown(mode: DisplayMode) {
      return write(markdown, mode)
    },
  }
}
