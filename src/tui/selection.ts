import type { BoxRenderable, Selection } from '@opentui/core'

// Only copy preview text, even if a drag ends over another pane. OpenTUI's
// Selection.getSelectedText() drops empty rows, so preserve their screen offsets.
function selectedRows(selection: Selection | null, viewport: BoxRenderable | null) {
  if (!selection || !viewport || selection.isDragging) return []
  const { anchor, focus, behavior } = selection
  if (behavior === 'cell' && anchor.x === focus.x && anchor.y === focus.y) return []
  if (
    anchor.x < viewport.x || anchor.x >= viewport.x + viewport.width ||
    anchor.y < viewport.y || anchor.y >= viewport.y + viewport.height
  ) return []

  return selection.selectedRenderables
    .filter((r) => !r.isDestroyed && r.parent?.parent === viewport)
    .map((r) => ({ y: r.y - viewport.y, text: r.getSelectedText() }))
    .filter((r) => r.text)
    .sort((a, b) => a.y - b.y)
}

export function previewSelection(selection: Selection | null, viewport: BoxRenderable | null) {
  let result = ''
  let last: number | undefined
  for (const row of selectedRows(selection, viewport)) {
    if (last !== undefined) result += '\n'.repeat(row.y - last)
    result += row.text
    last = row.y
  }
  return result
}

// Use the visible rows' source coordinates, not screen positions. A mixed
// selection references the working copy. Only a deletion-only range needs HEAD.
export function previewLocation(
  selection: Selection | null,
  viewport: BoxRenderable | null,
  path: string,
  visible: readonly { after?: number; before?: number }[]
) {
  const lines = selectedRows(selection, viewport).map(({ y }) => visible[y])
  const side = lines.some((line) => line?.after !== undefined) ? 'after' : 'before'
  const numbers = lines.map((line) => line?.[side]).filter((n) => n !== undefined)
  if (!numbers.length) return ''
  const start = Math.min(...numbers)
  const end = Math.max(...numbers)
  return path + ':' + start + (start === end ? '' : '-' + end)
}
