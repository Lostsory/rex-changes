import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import type { PreviewMode } from '../core/review'

export function localPreviewPreference(stateHome = process.env.XDG_STATE_HOME) {
  const base = stateHome && isAbsolute(stateHome) ? stateHome : join(homedir(), '.local', 'state')
  const dir = join(base, 'rex-changes')
  const path = join(dir, 'preview-mode')
  return {
    load(): PreviewMode {
      try {
        const mode = readFileSync(path, 'utf8').trim()
        if (mode === 'file' || mode === 'full' || mode === 'diff') return mode
      } catch {
        // First launch or an unavailable state directory.
      }
      return 'diff'
    },
    save(mode: PreviewMode): boolean {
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
    },
  }
}
