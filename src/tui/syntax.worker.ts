import type { TokenStream } from 'prismjs'
import type { Highlight, Input, Tone } from './syntax'

// Prism's browser worker protocol expects JSON strings. We send structured rows.
Object.assign(globalThis, { Prism: { disableWorkerMessageHandler: true } })
const Prism = require('prismjs') as typeof import('prismjs')
const load = require('prismjs/components/index.js') as typeof import('prismjs/components/index.js')

const tones = new Map<string, Tone>()
for (const [tone, types] of Object.entries({
  keyword: 'keyword atrule important directive control',
  type: 'class-name builtin namespace tag constant symbol',
  function: 'function function-variable method selector title',
  string: 'string char template-string regex attr-value url',
  literal: 'number boolean null color',
  comment: 'comment prolog doctype',
  property: 'property attr-name variable key',
  operator: 'operator entity',
})) {
  for (const type of types.split(' ')) tones.set(type, tone as Tone)
}

function highlight(input: Input[]) {
  const output: Highlight[][] = []
  let tokens = 0
  function paint(rows: Input[], old: boolean) {
    if (!rows.length) return
    const language = rows[0]!.language
    if (!Prism.languages[language]) load(language)
    let text = ''
    const starts: number[] = []
    for (const row of rows) {
      if (starts.length && !row.wrapped) text += '\n'
      starts.push(text.length)
      text += row.body
    }
    let index = 0
    let position = 0
    function visit(node: TokenStream, tone?: Tone) {
      if (Array.isArray(node)) {
        for (const child of node) visit(child, tone)
      } else if (typeof node !== 'string') {
        visit(node.content, tones.get(node.type) ?? tone)
      } else {
        const end = position + node.length
        while (position < end && index < rows.length) {
          const row = rows[index]!
          const start = starts[index]!
          const limit = start + row.body.length
          const to = Math.min(limit, end)
          if (tone && position < to && (!old || row.type === 'del')) {
            if (++tokens > 60000) throw Error('Preview too complex')
            const spans = output[row.index] ??= []
            spans.push([position - start, to - start, tone])
          }
          if (end <= limit) break
          index++
          position = starts[index] ?? end
        }
        position = end
      }
    }
    visit(Prism.tokenize(text, Prism.languages[language]!))
  }

  // Parse each hunk in isolation. Deleted lines must not open strings or
  // comments that would leak into the new side of the diff.
  let group: Input[] = []
  function flush() {
    if (group.some((row) => row.type === 'del')) paint(group.filter((row) => row.type !== 'add'), true)
    paint(group.filter((row) => row.type !== 'del'), false)
    group = []
  }
  for (const row of input) {
    const last = group.at(-1)
    if (last && (row.index !== last.index + 1 || row.language !== last.language)) flush()
    group.push(row)
  }
  flush()
  return output
}

self.onmessage = ({ data }: MessageEvent<Input[]>) => {
  try {
    self.postMessage(highlight(data))
  } catch {
    self.postMessage([])
  }
}
