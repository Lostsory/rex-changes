import type { BoxRenderable, Selection } from '@opentui/core'

// Only copy preview text, even if a drag ends over another pane. OpenTUI's
// Selection.getSelectedText() drops empty rows, so preserve their screen offsets.
export function previewSelection(selection: Selection | null, viewport: BoxRenderable | null) {
  if (!selection || !viewport || selection.isDragging) return ''
  const { anchor, focus, behavior } = selection
  if (behavior === 'cell' && anchor.x === focus.x && anchor.y === focus.y) return ''
  if (
    anchor.x < viewport.x || anchor.x >= viewport.x + viewport.width ||
    anchor.y < viewport.y || anchor.y >= viewport.y + viewport.height
  ) return ''

  const rows = selection.selectedRenderables
    .filter((r) => !r.isDestroyed && r.parent?.parent === viewport)
    .sort((a, b) => a.y - b.y)
  let result = ''
  let last: number | undefined
  for (const row of rows) {
    const text = row.getSelectedText()
    if (!text) continue
    if (last !== undefined) result += '\n'.repeat(row.y - last)
    result += text
    last = row.y
  }
  return result
}
