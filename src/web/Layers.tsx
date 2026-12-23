import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Change } from './Editor.tsx'
import { around, icon, rows, type Icon } from './layers.ts'
import type { Branch, Tree } from './tree.ts'
import { isUndo, undoTyping } from './typing.ts'

/** Lines in a box of 14 by 14. */
const ICONS: Record<Icon, string> = {
  frame: 'M2.5 2.5h9v9h-9z',
  row: 'M2.5 2.5h3v9h-3zM8.5 2.5h3v9h-3z',
  column: 'M2.5 2.5h9v3h-9zM2.5 8.5h9v3h-9z',
  text: 'M3 4.5v-2h8v2M7 2.5v9M5.5 11.5h3',
  vector: 'M2 9.5h2.5V12H2zM9.5 2H12v2.5H9.5zM3.25 9.5C3.25 5 5 3.25 9.5 3.25',
}
/** Deeper layers are not moved further to the right, or no room would be left for their names. */
const DEEPEST = 8

/** Takes the place of a name while it is changed. Null leaves it as it was. */
function Name({ name, done }: { name: string; done: (name: string | null) => void }) {
  const field = useRef<HTMLInputElement>(null), over = useRef(false)
  useLayoutEffect(() => { field.current!.select() }, [])
  const finish = (typed: string | null) => {
    if (over.current) return
    over.current = true
    done(typed?.trim() && typed !== name ? typed.trim() : null)
  }
  return (
    <input ref={field} autoFocus defaultValue={name} aria-label="Layer name" spellCheck={false} onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        // The window's own keys, such as Delete, are not for someone who is typing.
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') finish(null)
        else if (e.key === 'Enter') finish(e.currentTarget.value)
        else if (isUndo(e)) undoTyping(e)
      }} />
  )
}

type Act = { select: (id: string) => void; fold: (id: string) => void; rename: (id: string | null) => void; change: Change }

const Layer = memo(function Layer({ branch: { node }, depth, open, selected, naming, act }: { branch: Branch; depth: number; open: boolean | null; selected: boolean; naming: boolean; act: Act }) {
  const { id, name } = node
  return (
    <div className="layer" data-layer={id} data-selected={selected || undefined} style={{ '--depth': Math.min(depth, DEEPEST) } as object}>
      {open === null ? <i /> : (
        <button className="fold" aria-expanded={open} aria-label={`${open ? 'Fold' : 'Open'} ${name}`} onClick={() => act.fold(id)}>
          <svg viewBox="0 0 14 14"><path d="M5.5 4 8.5 7 5.5 10" /></svg>
        </button>
      )}
      <svg viewBox="0 0 14 14" aria-hidden="true"><path d={ICONS[icon(node)]} /></svg>
      {naming ? <Name name={name} done={(next) => { act.rename(null); if (next) void act.change(id, { name: next }) }} />
        : <button aria-pressed={selected} onClick={() => act.select(id)} onDoubleClick={() => act.rename(id)} onKeyDown={(e) => { if (e.key === 'F2') act.rename(id) }}>{name}</button>}
    </div>
  )
})

type Props = { tree: Tree; selected: string | null; select: (id: string) => void; change: Change; /** Shows on the canvas where a layer is. */ point: (id: string | null) => void }

/** Not drawn again while something is dragged: only the preview changes then. */
export const Layers = memo(function Layers({ tree, selected, select, change, point }: Props) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set()), [naming, setNaming] = useState<string | null>(null)
  const list = useRef<HTMLElement>(null), reveal = useRef<string | null>(null), now = useRef(tree)
  const act = useMemo<Act>(() => ({
    select, change, rename: setNaming,
    fold: (id) => setOpened((old) => {
      const next = new Set(old)
      if (!next.delete(id)) next.add(id)
      return next
    }),
  }), [select, change])
  useLayoutEffect(() => { now.current = tree })
  // A layer that was selected on the canvas can be in a folded frame, or far down in the list.
  useLayoutEffect(() => {
    reveal.current = selected
    const frames = selected ? around(now.current, selected) : []
    setOpened((old) => (frames.every((id) => old.has(id)) ? old : new Set([...old, ...frames])))
  }, [selected])
  useLayoutEffect(() => {
    const row = reveal.current && list.current!.querySelector(`[data-layer="${reveal.current}"]`)
    if (!row) return
    reveal.current = null
    row.scrollIntoView({ block: 'nearest' })
  })
  const lines = useMemo(() => rows(tree.roots, opened), [tree.roots, opened])
  return (
    <nav ref={list} aria-label="Layers" onPointerLeave={() => point(null)}
      onPointerOver={(e) => point((e.target as Element).closest('[data-layer]')?.getAttribute('data-layer') ?? null)}>
      {lines.map(({ branch, depth, open }) => (
        <Layer key={branch.node.id} branch={branch} depth={depth} open={open} selected={branch.node.id === selected} naming={branch.node.id === naming} act={act} />
      ))}
    </nav>
  )
})
