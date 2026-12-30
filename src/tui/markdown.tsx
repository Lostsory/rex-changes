import { TextAttributes as Attr, type MouseEvent } from '@opentui/core'
import { useRef } from 'react'
import { headingSlug } from '../core/markdownLink'
import { marked, type Token, type MarkedToken, type Tokens } from 'marked'
import { usePointer } from './pointer'
import { palette as c } from '../theme/theme'
import { markMatches, type Matches } from './find'
import { syntaxParts, type Fence, type Highlight } from './syntax'
import { clean } from '../core/diff'

type Style = { fg?: string; bg?: string; attributes?: number; href?: string }
type Part = Style & { text: string }
type Row = { after: number; parts: Part[]; background?: string; heading?: string; code?: Fence; wrapPrefix?: number }
const accent = { fg: c.ui.accent }
const rule = { fg: c.diff.divider }
const strong = { fg: c.ui.bright, attributes: Attr.BOLD }
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const size = (parts: Part[]) => parts.reduce((n, p) => n + Bun.stringWidth(p.text), 0)
const newlines = (text: string) => text.split('\n').length - 1

// Keep destinations in memory for hit testing. Never embed a URL in terminal output.
function inline(tokens: Token[], style: Style = {}): Part[] {
  return (tokens as MarkedToken[]).flatMap<Part>((token) => {
    const children = (extra: Style) =>
      inline(('tokens' in token && token.tokens) || [], {
        ...style,
        ...extra,
        attributes: (style.attributes ?? 0) | (extra.attributes ?? 0),
      })
    switch (token.type) {
      case 'strong':
        return children({ attributes: Attr.BOLD })
      case 'em':
        return children({ attributes: Attr.ITALIC })
      case 'del':
        return children({ attributes: Attr.STRIKETHROUGH })
      case 'link':
        return children({ ...accent, attributes: Attr.UNDERLINE, href: token.href })
      case 'image':
        return {
          ...style,
          href: style.href ?? token.href,
          fg: c.ui.accent,
          attributes: (style.attributes ?? 0) | Attr.UNDERLINE,
          text: '[Image · ' + (token.text || 'image') + ']',
        }
      case 'codespan':
        return { ...style, fg: c.ui.notice, bg: c.ui.header, text: token.text }
      case 'br':
        return { text: '\n' }
      default:
        return 'tokens' in token && token.tokens
          ? children({})
          : { ...style, text: 'text' in token ? token.text : token.raw }
    }
  })
}

// Wrap before virtualizing so the scrollbar and hit testing use actual terminal rows.
function wrap(parts: Part[], width: number) {
  const lines: Part[][] = [[]]
  let used = 0
  for (const part of parts) {
    let run = ''
    function flush() {
      if (run) lines.at(-1)!.push({ ...part, text: run })
      run = ''
    }
    function next() {
      flush()
      lines.push([])
      used = 0
    }
    for (const word of part.text.match(/[a-zA-Z0-9_]+|[^a-zA-Z0-9_]+/g) ?? []) {
      const n = Bun.stringWidth(word)
      if (used && n <= width && n + used > width && /^[a-zA-Z0-9_]/.test(word)) next()
      if (n + used <= width && !word.includes('\n')) {
        run += word
        used += n
        continue
      }
      for (const { segment, index } of graphemes.segment(word)) {
        if (segment === '\n') {
          next()
          continue
        }
        const cells = Bun.stringWidth(segment)
        const following = word[index + segment.length] ?? ''
        const reserve = /[。，、！？：；）」』》】]/.test(following) ? 2 : 0
        if (used && used + cells + reserve > width) next()
        run += segment
        used += cells
      }
    }
    flush()
  }
  return lines
}

function tableRows(table: Tokens.Table, width: number, emit: (parts: Part[], offset: number) => void) {
  const headers = table.header.map((cell) => inline(cell.tokens, strong))
  const columns = headers.length
  const available = width - 3 * (columns - 1)
  if (available < columns * 5) {
    if (!table.rows.length) for (const header of headers) emit(header, 0)
    table.rows.forEach((row, i) => {
      if (i) emit([], i + 2)
      row.forEach((cell, k) => emit([...headers[k]!, { text: '  ' }, ...inline(cell.tokens)], i + 2))
    })
    return
  }
  const share = Math.floor(available / columns)
  const data = [headers, ...table.rows.map((row) => row.map((cell) => inline(cell.tokens)))]
  // Donate unused space in short columns to the longer descriptions.
  const ideal = headers.map((_, k) => data.reduce((n, row) => Math.max(n, size(row[k]!)), 1))
  const spare = available - ideal.reduce((sum, n) => sum + Math.min(n, share), 0)
  const wide = ideal.filter((n) => n > share).length
  const widths = ideal.map((n) => Math.min(n, share + Math.floor(spare / Math.max(1, wide))))
  data.forEach((row, i) => {
    const cells = row.map((cell, k) => wrap(cell, widths[k]!))
    const height = cells.reduce((n, cell) => Math.max(n, cell.length), 1)
    for (let y = 0; y < height; y++) {
      const line: Part[] = []
      cells.forEach((cell, k) => {
        if (k) line.push({ ...rule, text: ' │ ' })
        const parts = cell[y] ?? []
        line.push(...parts, { text: ' '.repeat(Math.max(0, widths[k]! - size(parts))) })
      })
      emit(line, i ? i + 1 : 0)
    }
    if (!i) emit([{ ...rule, text: widths.map((w) => '─'.repeat(w)).join('─┼─') }], 1)
  })
}

export function markdownRows(text: string, width: number): Row[] {
  const rows: Row[] = []
  const headings = new Set<string>()
  function blocks(tokens: Token[], line: number, indent = '', marker = '') {
    const widthLeft = () => Math.max(4, width - Bun.stringWidth(indent + marker))
    function add(parts: Part[], at = line, background?: string) {
      const prefix = indent + marker
      for (const [n, row] of wrap(parts, widthLeft()).entries()) {
        const lead = n ? indent + marker : prefix
        rows.push({
          after: at,
          parts: lead ? [{ ...accent, text: lead }, ...row] : row,
          wrapPrefix: n ? lead.length : undefined,
          background,
        })
        marker = ' '.repeat(Bun.stringWidth(marker))
      }
    }
    for (const t of tokens as MarkedToken[]) {
      switch (t.type) {
        case 'space':
          break
        case 'heading': {
          const parts = inline(t.tokens, { ...strong, fg: t.depth === 1 ? c.ui.bright : c.ui.accent })
          const slug = headingSlug(parts.map((p) => p.text).join(''))
          let id = slug
          for (let i = 1; headings.has(id); i++) id = slug + '-' + i
          headings.add(id)
          const first = rows.length
          add(parts)
          rows[first]!.heading = id
          if (t.depth === 1) add([{ ...rule, text: '─'.repeat(widthLeft()) }])
          break
        }
        case 'hr':
          add([{ ...rule, text: '─'.repeat(widthLeft()) }])
          break
        case 'blockquote':
          blocks(t.tokens, line, indent + marker + '│ ')
          break
        case 'list': {
          let at = line
          for (const [index, item] of t.items.entries()) {
            const bullet = item.task
              ? item.checked
                ? '☑ '
                : '☐ '
              : t.ordered
              ? String(Number(t.start) + index) + '. '
              : '• '
            blocks(item.tokens, at, indent + marker, bullet)
            at += newlines(item.raw)
          }
          break
        }
        case 'code': {
          if (t.lang) add([{ ...accent, text: ' ' + t.lang }], line, c.ui.header)
          const first = line + Number(!t.codeBlockStyle)
          const language = t.lang?.split(/\s+/)[0]
          t.text.split('\n').forEach((s: string, i: number) => {
            const start = rows.length
            add([{ text: ' ' + s }], first + i, c.ui.header)
            if (!language) return
            for (let n = start; n < rows.length; n++) {
              const row = rows[n]!
              const wrapped = n > start
              const body = row.parts.at(-1)?.text.slice(wrapped ? 0 : 1) ?? ''
              row.code = { language, body, wrapped }
            }
          })
          break
        }
        case 'table':
          tableRows(t, widthLeft(), (parts, n) => add(parts, line + n))
          break
        case 'def':
          break
        default: {
          const parts =
            'tokens' in t && t.tokens
              ? inline(t.tokens)
              : [{ text: ('text' in t ? t.text : t.raw).trimEnd() }]
          let at = line
          let current: Part[] = []
          for (const p of parts) {
            p.text.split('\n').forEach((s: string, i: number) => {
              if (i) {
                add(current, at++)
                current = []
              }
              if (s) current.push({ ...p, text: s })
            })
          }
          add(current, at)
        }
      }
      line += newlines(t.raw)
      if (t.raw.endsWith('\n\n') && rows.length && rows.at(-1)?.parts.length)
        rows.push({ after: line - 1, parts: [] })
    }
  }
  try {
    blocks(marked.lexer(text), 1)
    if (!rows.length) rows.push({ after: 1, parts: [{ text: 'Empty document', fg: c.ui.dim }] })
    return rows
  } catch {
    return [{ after: 1, parts: [{ text: 'Preview unavailable. Press 1 for source.', fg: c.ui.notice }] }]
  }
}

export function MarkdownLine({
  line,
  syntax,
  matches,
  onLink,
  onHint,
}: {
  line: Row
  syntax?: Highlight[]
  matches?: Matches
  onLink: (href: string) => void
  onHint: (hint: string) => void
}) {
  const pointer = usePointer()
  const down = useRef<{ x: number; y: number; href: string } | undefined>(undefined)
  function hit(e: MouseEvent) {
    if (!e.currentTarget) return
    let x = e.x - e.currentTarget.x
    if (x < 0) return
    for (const part of line.parts) {
      x -= Bun.stringWidth(clean(part.text))
      if (x < 0) return part.href
    }
  }
  const parts = syntax && line.code
    ? [...line.parts.slice(0, -1), { text: line.code.wrapped ? '' : ' ' }, ...syntaxParts(line.code.body, syntax)]
    : line.parts
  const events = line.parts.some((p) => p.href !== undefined)
    ? {
        onMouseDown(e: MouseEvent) {
          const href = hit(e)
          down.current = e.button === 0 && href !== undefined ? { x: e.x, y: e.y, href } : undefined
        },
        onMouseDrag() {
          down.current = undefined
        },
        onMouseUp(e: MouseEvent) {
          const start = down.current
          down.current = undefined
          if (e.button === 0 && start && start.x === e.x && start.y === e.y && start.href === hit(e))
            onLink(start.href)
        },
        ...pointer.hover(
          (e) => onHint(clean(hit(e) ?? '')),
          () => {
            down.current = undefined
            onHint('')
          }
        ),
      }
    : {}
  return (
    <box height={1} paddingX={2} backgroundColor={line.background}>
      <text
        height={1}
        fg={c.ui.text}
        selectable
        selectionBg={c.ui.accent}
        selectionFg={c.ui.background}
        {...events}
      >
        {markMatches(parts, matches).map(({ text, href, ...style }: Part, i) => (
          <span key={i} {...style}>
            {clean(text)}
          </span>
        ))}
      </text>
    </box>
  )
}
