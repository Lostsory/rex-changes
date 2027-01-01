import { basename, extname } from 'node:path'
import { useEffect, useState } from 'react'
import type { Line } from '../core/diff'
import { palette as c } from '../theme/theme'

export type Tone = Exclude<keyof typeof c.syntax, 'enabled'>
// Offsets are JS string indices. The original text remains the source for display and copying.
export type Highlight = [number, number, Tone]
export type Fence = { language: string; body: string; wrapped: boolean }
type Row = Line | { parts: unknown[]; code?: Fence }
export type Input = { index: number; body: string; language: string; type: Line['type']; wrapped?: boolean }

const languages = new Map<string, string>()
for (const names of [
  'typescript ts mts cts', 'tsx', 'javascript js mjs cjs', 'jsx', 'json jsonc', 'yaml yml', 'toml',
  'markup xml html htm svg plist vue', 'css', 'scss', 'markdown md mdx', 'sql', 'graphql gql',
  'python py pyw pyi', 'bash sh zsh shell', 'makefile make mk', 'docker dockerfile', 'lua', 'ruby rb',
  'swift', 'kotlin kt kts', 'java', 'groovy gradle', 'c h', 'cpp c++ cc cxx hpp hh ino',
  'objectivec m mm objc', 'csharp cs', 'go', 'rust rs', 'zig', 'dart', 'php', 'diff patch',
]) {
  const namesList = names.split(' ')
  for (const name of namesList) languages.set(name, namesList[0]!)
}

export function syntaxInput(path: string, rows: Row[]) {
  if (!c.syntax.enabled || !rows.length || rows.length > 12000) return []
  const ext = extname(path).slice(1) || basename(path)
  const language = languages.get(ext.toLowerCase())
  const input: Input[] = []
  let size = 0
  for (const [index, row] of rows.entries()) {
    if ('parts' in row) {
      if (!row.code) continue
      const lang = languages.get(row.code.language.toLowerCase())
      if (!lang) continue
      input.push({ ...row.code, index, language: lang, type: 'context' })
    } else {
      if (!language) return []
      if (row.type !== 'context' && row.type !== 'add' && row.type !== 'del') continue
      input.push({ index, language, type: row.type, body: row.body })
    }
    size += input.at(-1)!.body.length + 1
    if (size > 256 * 1024) return []
  }
  return input
}

// Keep grammar loading and tokenization off the input thread. Never reuse the
// result of a previous tab, worktree or diff mode, even for the same file name.
export function useSyntax(path: string, rows: Row[]) {
  const [result, setResult] = useState<{ rows: Row[]; spans: Highlight[][] }>()
  useEffect(() => {
    const input = syntaxInput(path, rows)
    if (!input.length) {
      setResult(undefined)
      return
    }
    let worker: Worker | undefined
    let timeout: ReturnType<typeof setTimeout>
    let stopped = false
    function stop() {
      if (stopped) return
      stopped = true
      clearTimeout(timeout)
      worker?.terminate()
    }
    try {
      worker = new Worker(new URL('./syntax.worker.ts', import.meta.url), { smol: true })
      worker.onmessage = ({ data }: MessageEvent<Highlight[][]>) => {
        if (!stopped) setResult({ rows, spans: data })
        stop()
      }
      worker.onerror = stop
      timeout = setTimeout(stop, 1500)
      worker.postMessage(input)
    } catch {
      stop()
    }
    return stop
  }, [path, rows])
  return result?.rows === rows ? result.spans : undefined
}

// Clip only the styles, never reconstruct the line from tokens. A replacement
// highlight wins over token color inside the exact changed word.
export function syntaxParts(text: string, spans?: Highlight[], offset = 0, mark?: [number, number], bg?: string) {
  const parts: { text: string; fg?: string; bg?: string }[] = []
  let cursor = 0
  function emit(to: number, fg?: string, background?: string) {
    if (to <= cursor) return
    parts.push({ text: text.slice(cursor, to), fg, bg: background })
    cursor = to
  }
  function run(to: number, fg?: string) {
    if (mark && mark[0] < to && mark[1] > cursor) {
      emit(mark[0], fg)
      emit(Math.min(to, mark[1]), c.ui.bright, bg)
    }
    emit(to, fg)
  }
  for (const [start, end, tone] of spans ?? []) {
    if (start >= offset + text.length) break
    if (end <= offset) continue
    run(start - offset)
    run(Math.min(end - offset, text.length), c.syntax[tone])
  }
  run(text.length)
  return parts
}
