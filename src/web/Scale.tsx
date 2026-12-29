import { useRef, useState } from 'react'
import type { Fail } from './Editor.tsx'
import { times } from './scale.ts'
import { isHistory, isUndo, typingFirst, undoTyping } from './typing.ts'

/** A size to scale what is selected to, while that tool is on. */
export function Scale({ scale, fail }: { scale: (by: number) => Promise<boolean>; fail: Fail }) {
  const [typed, setTyped] = useState('')
  /** Whether one is being saved. A second Enter would scale what the first one has made. */
  const busy = useRef(false)
  const [turn] = useState(typingFirst)
  const go = async () => {
    if (busy.current) return
    const by = times(typed)
    if (typeof by === 'string') return fail(by)
    busy.current = true
    try {
      // What was typed since then is for the next one, and stays.
      if (!(await scale(by))) return
      setTyped((now) => (now === typed ? '' : now))
      turn.done()
    } finally {
      busy.current = false
    }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void go() }}>
      <h2>Scale</h2>
      <label className="field"><span>Size</span><input value={typed} placeholder="2 or 50%" onChange={(e) => { setTyped(e.target.value); turn.typed(isHistory(e)) }} onKeyDown={(e) => {
        if (e.key === 'Escape') { setTyped(''); turn.done() }
        // Undoes the typing if there is any. Otherwise the last change, as everywhere else.
        else if (isUndo(e) && turn.isTyping(typed, e.shiftKey)) undoTyping(e)
      }} /></label>
      <p>Drag a handle, or type a size and press Enter. Letters, corners, strokes and spacing go along.</p>
    </form>
  )
}
