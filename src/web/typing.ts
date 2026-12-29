import type { KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'

export const isUndo = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'

/** The field changed because typing was undone or redone. */
export const isHistory = (e: { nativeEvent: Event }) => ((e.nativeEvent as InputEvent).inputType ?? '').startsWith('history')

/** Knows whether Ctrl+Z is for what was typed in a field, which comes first, or for the design. */
export function typingFirst() {
  /** Whether typing was undone last, so that it can come back, also when the field is empty now. */
  let undone = false
  return {
    /** `history` says that the typing was undone or redone. */
    typed(history: boolean) { undone = history },
    /** Call it when the field was emptied in another way. */
    done() { undone = false },
    /** Call it for each Ctrl+Z, with what is in the field. `redo` says that Shift was held. */
    isTyping(text: string, redo: boolean): boolean {
      const typing = text !== '' || (redo && undone)
      // The design has the last undo now, so the next redo is for it too.
      if (!typing) undone = false
      return typing
    },
  }
}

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
