import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { moved, places, shifted, trimmed, type Placed, type Writing } from './accents.ts'
import type { Mark } from './Accents.tsx'
import { Canvas, type Painted, type View } from './Canvas.tsx'
import { closeDesign, edit, redo, select, undo, type Shown } from './design.ts'
import type { Accent } from './generated/Accent.ts'
import type { Node } from './generated/Node.ts'
import type { Op } from './generated/Op.ts'
import { usePhotos } from './photos.ts'
import { photoOps } from './picture.ts'
import { Layers } from './Layers.tsx'
import { Panel } from './Panel.tsx'
import { overlay, type Preview } from './tree.ts'

/** Does an action, and shows why if it fails. Says whether it worked. */
export type Run = (action: Promise<unknown>) => Promise<boolean>
/** Saves properties of one node. Says whether it worked. */
export type Change = (id: string, props: Record<string, unknown>) => Promise<boolean>

/** Saves changes that are not drawn before that. Answers once they are on screen, or with false if they were refused. */
export type Save = (ops: Op[]) => Promise<boolean>
/** Tells the user what went wrong. */
export type Fail = (message: string) => void

export function Editor({ design, revision, run }: { design: NonNullable<Shown['design']>; revision: number; run: Run }) {
  const { name, tree } = design
  const [selected, setSelected] = useState<string | null>(null)
  /** What has its color open in the panel, the last one opened at the end. */
  const [painted, setPainted] = useState<readonly Painted[]>([])
  // `until` is the revision that has the change. Until it is shown, the preview stays, so that nothing jumps back.
  const [pending, setPending] = useState<{ preview: Preview; until: number; saving: boolean } | null>(null)
  const preview = pending && revision < pending.until ? pending.preview : null
  // The panel shows a change once it is being saved. During a drag it would only slow the drag down.
  const saving = pending?.saving ? preview : null, settled = useMemo(() => overlay(tree, saving), [tree, saving])
  const view = useRef<View>(null), percent = useRef<HTMLButtonElement>(null)

  const setPreview = useCallback((next: Preview | null) => setPending(next && { preview: next, until: Infinity, saving: false }), [])
  const saved = useRef(tree)
  useLayoutEffect(() => { saved.current = tree }, [tree])
  const [mark, setMark] = useState<Mark | null>(null)
  /** A text that is being typed in: the layer as it was, what was typed so far, and where its accents are by now. */
  const written = useRef<{ node: Node; text: string; placed: Placed[] } | null>(null)
  const writing = useCallback((id: string): Writing => ({
    // Remembered, also when the field is gone in which they were selected.
    mark: (text, { start, end }) => {
      const words = text.slice(start, end)
      setMark((now) => (now?.id === id && now.start === start && now.end === end && now.words === words ? now : { id, start, end, words }))
    },
    typing: (text, caret) => {
      const node = saved.current.branches.get(id)?.node
      if (text === null || node?.type !== 'text') { written.current = null; return }
      const old = written.current?.node === node ? written.current : { node, text: node.text, placed: places(node.text, node.accents) }
      written.current = { node, text, placed: shifted(old.text, text, old.placed, caret) }
    },
  }), [])
  const change: Change = useCallback(async (id, props) => {
    const node = saved.current.branches.get(id)?.node
    // Accents stay on the words they were on, which Rust cannot know.
    const accents: { accents?: Accent[] } = {}
    if (node?.type === 'text' && node.accents.length && typeof props.text === 'string') {
      const typed = written.current
      accents.accents = typed?.node === node && typed.text === props.text ? trimmed(typed.text, typed.placed) : moved(node.text, props.text, node.accents)
    }
    const changed = Object.entries({ ...accents, ...props })
    if (!changed.length) { setPending(null); return true }
    // Null asks for the default, which only Rust knows.
    const mine = { preview: { id, props: Object.fromEntries(changed.filter(([, value]) => value !== null)) }, until: Infinity, saving: true }
    setPending(mine)
    // Also when it looks the same as before: an earlier change may still be on its way. Rust skips what changes nothing.
    const action = edit([{ op: 'update', id, props: Object.fromEntries(changed) }])
    const worked = await run(action)
    const until = worked ? await action : 0
    // Unless the user is already changing something else.
    setPending((now) => (now === mine ? { ...mine, until } : now))
    return worked
  }, [run])

  /** Who waits for which revision to be on screen. */
  const waiting = useRef<{ until: number; go: () => void }[]>([]), latest = useRef(revision)
  useLayoutEffect(() => {
    latest.current = revision
    const ready = waiting.current.filter(({ until }) => until <= revision)
    waiting.current = waiting.current.filter(({ until }) => until > revision)
    ready.forEach(({ go }) => go())
  }, [revision])
  const save: Save = useCallback(async (ops) => {
    const action = edit(ops)
    if (!(await run(action))) return false
    const until = await action
    // Until then a field keeps what was typed, so that the old value does not come back for a moment.
    if (until > latest.current) await new Promise<void>((go) => waiting.current.push({ until, go }))
    return true
  }, [run])

  const node = selected ? settled.branches.get(selected)?.node as { [key in Painted]?: unknown } | undefined : undefined
  const aimed = painted.findLast((key) => typeof node?.[key] === 'object') ?? null
  const reorder = useCallback((id: string, parent: string, index: number) => void run(edit([{ op: 'move', id, parent, index }])), [run])
  /** Deletes a layer. It is selected again if that was refused. */
  const remove = useCallback(async (id: string) => {
    setSelected((now) => (now === id ? null : now))
    if (!(await run(edit([{ op: 'delete', id }])))) setSelected((now) => now ?? id)
  }, [run])
  /** Selects what the user pressed on the canvas, and shows it in the layer list even if it was selected already. */
  const [picked, setPicked] = useState(0)
  const pick = useCallback((id: string | null) => { setSelected(id); setPicked((times) => times + 1) }, [])
  const point = useCallback((id: string | null) => view.current?.point(id), [])
  const fail: Fail = useCallback((message) => void run(Promise.reject(message)), [run])

  usePhotos(view, async (spot, photos) => {
    const { ops, id } = photoOps(tree, spot, photos)
    if (await save(ops)) pick(id)
  }, fail)

  // The user is not waiting for this, and whatever breaks it also breaks their next action, which says so.
  useEffect(() => { select(selected).catch(() => {}) }, [selected])
  /** The field that had the focus last, until the user presses something else. */
  const field = useRef<Element | null>(null)
  /** Whether the user goes through the window with Tab. `:focus-visible` is no help: any key turns it on, also after a click. */
  const tabbing = useRef(false)
  useEffect(() => {
    const focus = (e: FocusEvent) => { field.current = (e.target as Element).closest('aside :is(input, textarea, select), nav input') }
    const press = () => { field.current = null; tabbing.current = false }
    addEventListener('focusin', focus)
    addEventListener('pointerdown', press, true)
    return () => { removeEventListener('focusin', focus); removeEventListener('pointerdown', press, true) }
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null)
      // Not the name of the key, which WebKit on Linux does not know for Shift+Tab.
      if (e.code === 'Tab') tabbing.current = true
      const target = e.target instanceof Element ? e.target : document.body
      // In the panel these keys are for its fields. An agent can take away the one that is typed in, and then they do nothing.
      if ((e.key === 'Delete' || e.key === 'Backspace') && !target.closest('input, textarea, select, aside') && field.current?.isConnected !== false) {
        // Someone who goes through the list with the keyboard means the layer they are at.
        const at = tabbing.current && target.closest('[data-layer]')?.getAttribute('data-layer'), id = at || selected
        if (!id || !tree.branches.has(id)) return
        e.preventDefault()
        return void remove(id)
      }
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return
      e.preventDefault()
      void run(e.shiftKey ? redo() : undo())
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [run, remove, selected, tree])

  return (
    <div className="app">
      <header>
        <button onClick={() => run(closeDesign())}>All designs</button>
        <strong>{name}</strong>
        <button onClick={() => run(undo())}>Undo</button>
        <button onClick={() => run(redo())}>Redo</button>
        <button ref={percent} title="Back to 100%" onClick={() => view.current?.reset()} />
      </header>
      <Layers tree={settled} selected={selected} picked={picked} select={setSelected} change={change} fail={fail} point={point} />
      <Canvas ref={view} tree={tree} preview={preview} setPreview={setPreview} change={change} reorder={reorder} fail={fail}
        selected={selected} painted={aimed} select={setSelected} pick={pick} writing={writing} percent={percent} />
      <Panel tree={settled} selected={selected} change={change} setPreview={setPreview} setPainted={setPainted} mark={mark} writing={writing} save={save} fail={fail} />
    </div>
  )
}
