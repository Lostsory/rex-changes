import type { MouseEvent, Renderable } from '@opentui/core'
import { useBlur, useFocus } from '@opentui/react'
import { createContext, useContext, useEffect, useMemo } from 'react'

// OpenTUI can synthesize "over" after layout changes using the last pointer position.
// Only real movement should start a highlight. Nested controls can both be hovered.
function createPointer() {
  let focused = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const exits = new Map<Renderable, () => void>()
  function clear() {
    clearTimeout(timer)
    for (const leave of exits.values()) leave()
    exits.clear()
  }
  function inside(e: MouseEvent) {
    const box = e.currentTarget
    return (
      focused &&
      box &&
      e.x >= box.x &&
      e.x < box.x + box.width &&
      e.y >= box.y &&
      e.y < box.y + box.height
    )
  }
  return {
    focus() {
      focused = true
    },
    blur() {
      focused = false
      clear()
    },
    dispose() {
      clearTimeout(timer)
      exits.clear()
    },
    scroll(e: MouseEvent) {
      clear()
      return inside(e)
    },
    hover(move: (e: MouseEvent) => void, leave: () => void) {
      return {
        onMouseMove(e: MouseEvent) {
          if (!inside(e) || !e.currentTarget) return
          exits.set(e.currentTarget, leave)
          move(e)
          // Crossing a pane or monitor boundary may send neither mouse-out nor blur.
          clearTimeout(timer)
          timer = setTimeout(clear, 1500)
        },
        onMouseOut(e: MouseEvent) {
          if (e.currentTarget) exits.delete(e.currentTarget)
          leave()
        },
      }
    },
  }
}

export const PointerContext = createContext<ReturnType<typeof createPointer> | null>(null)
export const usePointer = () => useContext(PointerContext)!

export function usePanelPointer() {
  const pointer = useMemo(createPointer, [])
  useBlur(pointer.blur)
  useFocus(pointer.focus)
  useEffect(() => pointer.dispose, [pointer])
  return pointer
}
