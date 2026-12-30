import { clean, parseDiff, type Line } from './diff'

export type FileChange = {
  path: string
  old?: string
  code: string
  state: 'changed' | 'clean' | 'ignored'
  oid?: string
  xy?: string
  conflict?: boolean
  note?: string
  plus?: number
  minus?: number
}
export type WorkingTree = {
  branch: string
  rows: FileChange[]
  allFiles: FileChange[]
  // Paths end in /. True once the directory's immediate children have been read.
  ignoredFolders?: Map<string, boolean>
}
export type ReviewState = WorkingTree & { error?: string }
export type Worktree = { path: string; branch: string; unavailable: boolean }
export type PreviewMode = 'file' | 'diff' | 'full'

export interface ReviewSource {
  readonly projectName?: string
  readonly launchPath?: string
  readonly worktrees?: {
    current: string
    list(): Worktree[]
    open(path: string): ReviewSource
  }
  snapshot(): WorkingTree
  expandIgnored?(path: string): WorkingTree
  // File returns plain lines. Diff and Full return unified patches.
  preview(file: FileChange, mode: PreviewMode, context: number): string[]
  // Return undefined if the supplied version is still current.
  image?(
    file: FileChange,
    previous?: string
  ): Promise<{ version: string; bytes: Uint8Array } | undefined>
  subscribe?(refresh: (tree?: ReviewState) => void): () => void
}

export function fileStatus(file: FileChange) {
  if (file.state !== 'changed') return 'unchanged'
  switch (file.code) {
    case 'A':
      return 'added'
    case 'M':
      return 'modified'
    case 'R':
      return 'renamed'
    case 'D':
      return 'deleted'
    default:
      return 'other'
  }
}

export function changeTotals(rows: FileChange[]) {
  let plus = 0,
    minus = 0,
    approximate = false
  for (const file of rows) {
    plus += file.plus ?? 0
    minus += file.minus ?? 0
    if (file.note) approximate = true
  }
  return { plus, minus, approximate }
}

const errorText = (e: unknown) => clean(e instanceof Error ? e.message : String(e))

export function readState(source: ReviewSource): ReviewState {
  try {
    return source.snapshot()
  } catch (e) {
    return { rows: [], allFiles: [], branch: '', error: errorText(e) }
  }
}

export function readPreview(
  source: ReviewSource,
  file: FileChange,
  mode: PreviewMode = 'diff',
  context = 3
): Line[] {
  try {
    if (file.state !== 'changed') mode = 'file'
    const raw = source.preview(file, mode, context)
    if (mode === 'file')
      return raw.map((body, i) => ({
        type: 'context' as const,
        body: clean(body),
        after: i + 1,
      }))
    const parsed = parseDiff(raw)
    // A pure rename or permission change has metadata but no Git hunk.
    if (
      mode === 'full' &&
      !file.conflict &&
      file.note !== 'binary' &&
      !parsed.some((l) => l.type === 'hunk')
    ) {
      const content = readPreview(source, file, 'file')
      return [...parsed, ...content.map((line) => ({ ...line, before: line.after }))]
    }
    let firstHunk = true
    return parsed.filter((line) => {
      if (line.type === 'section') firstHunk = true
      if (line.type !== 'hunk') return true
      const show = !firstHunk || line.body.length > 0
      firstHunk = false
      return show
    })
  } catch (e) {
    return parseDiff([errorText(e)])
  }
}
