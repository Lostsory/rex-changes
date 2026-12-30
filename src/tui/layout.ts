export const clamp = (n: number, limit: number) => Math.max(0, Math.min(n, limit))
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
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
