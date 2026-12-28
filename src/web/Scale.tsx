import { useState } from 'react'
import type { Fail } from './Editor.tsx'
import { times } from './scale.ts'

/** A size to scale what is selected to, while that tool is on. */
export function Scale({ scale, fail }: { scale: (by: number) => Promise<boolean>; fail: Fail }) {
  const [typed, setTyped] = useState('')
  const go = async () => {
    const by = times(typed)
    if (typeof by === 'string') return fail(by)
    if (await scale(by)) setTyped('')
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void go() }}>
      <h2>Scale</h2>
      <label className="field"><span>Size</span><input value={typed} placeholder="2 or 50%" onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setTyped('') }} /></label>
      <p>Drag a handle, or type a size and press Enter. Letters, corners, strokes and spacing go along.</p>
    </form>
  )
}
