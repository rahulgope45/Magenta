import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, type View } from './Canvas.tsx'
import { closeDesign, edit, redo, select, undo, type Shown } from './design.ts'
import { Layers } from './Layers.tsx'
import { Panel } from './Panel.tsx'
import { overlay, type Preview } from './tree.ts'

/** Does an action, and shows why if it fails. Says whether it worked. */
export type Run = (action: Promise<unknown>) => Promise<boolean>
/** Saves properties of one node. Says whether it worked. */
export type Change = (id: string, props: Record<string, unknown>) => Promise<boolean>

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

export function Editor({ design, revision, run }: { design: NonNullable<Shown['design']>; revision: number; run: Run }) {
  const { name, tree } = design
  const [selected, setSelected] = useState<string | null>(null)
  // `until` is the revision that has the change. Until it is shown, the preview stays, so that nothing jumps back.
  const [pending, setPending] = useState<{ preview: Preview; until: number; saving: boolean } | null>(null)
  const preview = pending && revision < pending.until ? pending.preview : null
  // The panel shows a change once it is being saved. During a drag it would only slow the drag down.
  const saving = pending?.saving ? preview : null, settled = useMemo(() => overlay(tree, saving), [tree, saving])
  const saved = useRef(tree), view = useRef<View>(null), percent = useRef<HTMLButtonElement>(null)
  useEffect(() => { saved.current = tree }, [tree])

  const setPreview = useCallback((next: Preview | null) => setPending(next && { preview: next, until: Infinity, saving: false }), [])
  const change: Change = useCallback(async (id, props) => {
    const node = saved.current.branches.get(id)?.node as Record<string, unknown> | undefined
    const changed = Object.entries(props).filter(([key, value]) => !same(node?.[key], value))
    if (!changed.length) { setPending(null); return true }
    // Null asks for the default, which only Rust knows.
    const mine = { preview: { id, props: Object.fromEntries(changed.filter(([, value]) => value !== null)) }, until: Infinity, saving: true }
    setPending(mine)
    const action = edit([{ op: 'update', id, props: Object.fromEntries(changed) }])
    const worked = await run(action)
    const until = worked ? await action : 0
    // Unless the user is already changing something else.
    setPending((now) => (now === mine ? { ...mine, until } : now))
    return worked
  }, [run])

  const reorder = useCallback((id: string, parent: string, index: number) => void run(edit([{ op: 'move', id, parent, index }])), [run])
  const fail = useCallback((message: string) => void run(Promise.reject(message)), [run])

  // The user is not waiting for this, and whatever breaks it also breaks their next action, which says so.
  useEffect(() => { select(selected).catch(() => {}) }, [selected])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null)
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return
      e.preventDefault()
      void run(e.shiftKey ? redo() : undo())
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [run])

  return (
    <div className="app">
      <header>
        <button onClick={() => run(closeDesign())}>All designs</button>
        <strong>{name}</strong>
        <button onClick={() => run(undo())}>Undo</button>
        <button onClick={() => run(redo())}>Redo</button>
        <button ref={percent} title="Back to 100%" onClick={() => view.current?.reset()} />
      </header>
      <Layers tree={tree} selected={selected} select={setSelected} />
      <Canvas ref={view} tree={tree} preview={preview} setPreview={setPreview} change={change} reorder={reorder} fail={fail}
        selected={selected} select={setSelected} percent={percent} />
      <Panel tree={settled} selected={selected} change={change} setPreview={setPreview} />
    </div>
  )
}
