import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Change, Fail } from './Editor.tsx'
import { around, icon, rows, type Icon } from './layers.ts'
import type { Branch, Tree } from './tree.ts'
import { isUndo, undoTyping } from './typing.ts'

/** Lines in a box of 14 by 14. */
export const ICONS: Record<Icon, string> = {
  frame: 'M2.5 2.5h9v9h-9z',
  group: 'M2.5 5V2.5H5M9 2.5h2.5V5M11.5 9v2.5H9M5 11.5H2.5V9M5 5h4v4H5z',
  row: 'M2.5 2.5h3v9h-3zM8.5 2.5h3v9h-3z',
  column: 'M2.5 2.5h9v3h-9zM2.5 8.5h9v3h-9z',
  text: 'M3 4.5v-2h8v2M7 2.5v9M5.5 11.5h3',
  vector: 'M2 9.5h2.5V12H2zM9.5 2H12v2.5H9.5zM3.25 9.5C3.25 5 5 3.25 9.5 3.25',
  rectangle: 'M1.5 4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z',
  ellipse: 'M12 7A5 5 0 1 1 2 7 5 5 0 1 1 12 7z',
  line: 'M2.5 11.5l9-9',
  arrow: 'M2.5 11.5l9-9M6 2.5h5.5V8',
}
/** Deeper layers are not moved further to the right, or no room would be left for their names. */
const DEEPEST = 8

/** The layer whose name is changed, with what was typed before if that could not be saved. */
type Naming = { id: string; typed: string | null }
/** Null leaves the name as it was. */
export type Done = (name: string | null, how: 'key' | 'left') => void

/** Takes the place of a name while it is changed. */
export function Name({ name, label = 'Layer name', typed, done }: { name: string; label?: string; typed: string | null; done: Done }) {
  const field = useRef<HTMLInputElement>(null), before = useRef(''), over = useRef(false)
  useLayoutEffect(() => {
    const el = field.current!
    // As the field has it, because it leaves out line breaks. Not the name of later on, which an agent can have changed.
    before.current = el.value
    el.focus({ preventScroll: true })
    if (typed === null) el.select()
    else el.value = typed
    // A field that goes away with its layer has nothing to save.
    return () => { over.current = true }
  }, [])
  const finish = (text: string | null, how: 'key' | 'left') => {
    if (over.current) return
    over.current = true
    done(text?.trim() && text !== before.current ? text.trim() : null, how)
  }
  return (
    <input ref={field} defaultValue={name} aria-label={label} spellCheck={false} onBlur={(e) => finish(e.currentTarget.value, 'left')}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // The window's own keys, such as Delete, are not for someone who is typing.
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') finish(null, 'key')
        else if (e.key === 'Enter') finish(e.currentTarget.value, 'key')
        else if (isUndo(e)) undoTyping(e)
      }} />
  )
}

type Act = { select: (id: string, more: boolean) => void; fold: (id: string) => void; rename: (id: string) => void; named: (id: string, ...done: Parameters<Done>) => void }

const Layer = memo(function Layer({ branch: { node }, depth, open, selected, naming, act }: { branch: Branch; depth: number; open: boolean | null; selected: boolean; naming: Naming | null; act: Act }) {
  const { id, name } = node
  return (
    <div className="layer" data-layer={id} data-selected={selected || undefined} onClick={(e) => act.select(id, e.shiftKey)} onDoubleClick={() => act.rename(id)}
      style={{ '--depth': Math.min(depth, DEEPEST) } as object}>
      {open === null ? <i /> : (
        <button className="fold" aria-expanded={open} aria-label={`${open ? 'Fold' : 'Open'} ${name}`} onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); act.fold(id) }}>
          <svg viewBox="0 0 14 14"><path d="M5.5 4 8.5 7 5.5 10" /></svg>
        </button>
      )}
      <svg viewBox="0 0 14 14" aria-hidden="true"><path d={ICONS[icon(node)]} /></svg>
      {naming ? <Name name={name} typed={naming.typed} done={(...done) => act.named(id, ...done)} />
        : <button aria-pressed={selected} onKeyDown={(e) => { if (e.key === 'F2') act.rename(id) }}>{name}</button>}
    </div>
  )
})

type Props = {
  tree: Tree
  selection: readonly string[]
  /** Goes up each time the user selects a layer on the canvas, also the same one again. */
  picked: number
  /** Selects a layer. With `more` it is added, or taken out again. */
  select: (id: string, more: boolean) => void
  change: Change
  fail: Fail
  /** Shows on the canvas where a layer is. */
  point: (id: string | null) => void
}

/** Not drawn again while something is dragged: only the preview changes then. */
export const Layers = memo(function Layers({ tree, selection, picked, select, change, fail, point }: Props) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set()), [naming, setNaming] = useState<Naming | null>(null)
  const list = useRef<HTMLElement>(null), reveal = useRef<string | null>(null), focus = useRef<string | null>(null)
  const act = useMemo<Act>(() => ({
    select,
    rename: (id) => setNaming({ id, typed: null }),
    named: (id, name, how) => {
      setNaming(null)
      if (how === 'key') focus.current = id
      // What could not be saved is not thrown away, unless another name is being changed by then.
      if (name) void change(id, { name }).then((worked) => { if (!worked) setNaming((other) => other ?? { id, typed: name }) })
    },
    fold: (id) => setOpened((old) => {
      const next = new Set(old)
      if (!next.delete(id)) next.add(id)
      return next
    }),
  }), [select, change])
  // A layer that was selected on the canvas can be in a folded frame, or far down in the list. An agent can also move it into one.
  const path = JSON.stringify([...new Set(selection.flatMap((id) => around(tree, id)))]), last = selection.at(-1) ?? null, chosen = useMemo(() => new Set(selection), [selection])
  useLayoutEffect(() => {
    reveal.current = last
    const frames: string[] = JSON.parse(path)
    setOpened((old) => (frames.every((id) => old.has(id)) ? old : new Set([...old, ...frames])))
  }, [last, path, picked])
  useLayoutEffect(() => {
    const row = (id: string | null) => (id ? list.current!.querySelector<HTMLElement>(`[data-layer="${id}"]`) : null)
    const shown = row(reveal.current), named = row(focus.current)?.querySelector<HTMLElement>('[aria-pressed]')
    if (shown) { reveal.current = null; shown.scrollIntoView({ block: 'nearest' }) }
    if (named) { focus.current = null; named.focus({ preventScroll: true }) }
  })
  const lines = useMemo(() => rows(tree.roots, opened), [tree.roots, opened])
  useEffect(() => {
    if (!naming || lines.some(({ branch }) => branch.node.id === naming.id)) return
    setNaming(null)
    fail('This layer was deleted or moved while you were renaming it.')
  }, [lines, naming, fail])
  return (
    <nav ref={list} aria-label="Layers" onPointerLeave={() => point(null)}
      onPointerOver={(e) => point((e.target as Element).closest('[data-layer]')?.getAttribute('data-layer') ?? null)}>
      {lines.map(({ branch, depth, open }) => (
        <Layer key={branch.node.id} branch={branch} depth={depth} open={open} selected={chosen.has(branch.node.id)} naming={branch.node.id === naming?.id ? naming : null} act={act} />
      ))}
    </nav>
  )
})
