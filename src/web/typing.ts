import type { KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'

export const isUndo = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'

/** The field changed because typing was undone or redone. */
export const isHistory = (e: { nativeEvent: Event }) => ((e.nativeEvent as InputEvent).inputType ?? '').startsWith('history')

/** Undoes or redoes what was typed in the field, and not a change to the design. WebKit on Linux has no keys for it. */
export function undoTyping(e: KeyboardEvent) {
  e.preventDefault()
  e.stopPropagation()
  // Deprecated, but the only way there is, and nothing is to replace it.
  document.execCommand(e.shiftKey ? 'redo' : 'undo')
}

/** Leaves the field that is typed in, which saves it, before a press changes what the field belongs to. */
export function leaveField() {
  const field = document.activeElement
  if (field instanceof HTMLInputElement) flushSync(() => field.blur())
}
