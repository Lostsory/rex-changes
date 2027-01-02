export const clamp = (n: number, limit: number) => Math.max(0, Math.min(n, limit))
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

// Scroll in terminal cells. Keep a blank cell when the left edge bisects a
// wide glyph, but never put padding or an ellipsis in the selectable text.
export function previewSlice(body: string, pan: number, width: number) {
  if (!pan && Bun.stringWidth(body) <= width) return { code: body, offset: 0, pad: 0 }
  if (/^[\x20-\x7e]*$/.test(body)) {
    return { code: body.slice(pan, pan + width), offset: Math.min(pan, body.length), pad: 0 }
  }
  let column = 0
  let offset = 0
  let end = 0
  let pad = 0
  for (const { segment, index } of segmenter.segment(body)) {
    const next = column + Bun.stringWidth(segment)
    if (column < pan) {
      offset = end = index + segment.length
      pad = Math.max(0, next - pan)
    } else if (next > pan + width) break
    else end = index + segment.length
    column = next
  }
  return { code: body.slice(offset, end), offset, pad }
}

export function clip(value: string, room: number, tail = false) {
  if (room <= 0) return ''
  if (Bun.stringWidth(value) <= room) return value
  let result = ''
  const segments = segmenter.segment(value)
  const parts = tail ? [...segments].reverse() : segments
  for (const { segment } of parts) {
    room -= Bun.stringWidth(segment)
    if (room < 1) break
    result = tail ? segment + result : result + segment
  }
  return tail ? '…' + result : result + '…'
}

export type SplitLayout = 'rows' | 'columns'
export const minPaneWidth = 28
export const minColumnsWidth = 2 * minPaneWidth + 1

// Include the divider in the first pane's share, matching the original height calculation.
export function splitGeometry(
  columns: boolean,
  width: number,
  height: number,
  header: number,
  stride: number,
  ratio: number
) {
  const size = columns ? width : height
  const min = (columns ? minPaneWidth : 3 * stride) + 1
  const max = size - (columns ? minPaneWidth : header + 4)
  const bound = (n: number) => Math.max(min, Math.min(n, max))
  const first = bound(Math.round(size * ratio))
  return {
    listWidth: columns ? first - 1 : width,
    listHeight: columns ? height : first - 1,
    paneWidth: columns ? width - first : width,
    paneHeight: columns ? height : height - first,
    ratioAt: (position: number) => bound(position + 1) / size,
  }
}
