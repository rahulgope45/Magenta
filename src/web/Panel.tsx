import { memo, type Dispatch, type SetStateAction } from 'react'
import type { Writing } from './accents.ts'
import { Accents, type Mark } from './Accents.tsx'
import type { Painted } from './Canvas.tsx'
import { Design } from './Design.tsx'
import type { Change, Fail, Run, Save } from './Editor.tsx'
import { Export } from './Export.tsx'
import { fields } from './fields.ts'
import { PenLook } from './Pen.tsx'
import type { Look, Pen } from './pen.ts'
import { Row } from './Row.tsx'
import { Scale } from './Scale.tsx'
import { layoutOf, type Preview, type Tree } from './tree.ts'

type Props = { tree: Tree; /** Whether the user draws around a part of the selected photo, and what starts or stops that. */ tracing: boolean; trace: (on: boolean) => void; selection: readonly string[]; change: Change; setPreview: (preview: Preview | null) => void; setPainted: Dispatch<SetStateAction<readonly Painted[]>>; mark: Mark | null; writing: (id: string) => Writing; save: Save; fail: Fail; run: Run; /** The box that the gradients of a layer are drawn in. */ room: (id: string) => { w: number; h: number }; group: () => void; ungroup: () => void; /** The pencil or brush, while it is on. */ pen: Pen | null; look: Look | null; setLook: (pen: Pen, look: Look) => void; /** Scales what is selected, while that tool is on. */ scale: ((by: number) => Promise<boolean>) | null }

export const Panel = memo(function Panel({ tree, selection, change, setPreview, setPainted, mark, writing, save, fail, run, room, group, ungroup, pen, look, setLook, scale, tracing, trace }: Props) {
  const { node, saved } = (selection.length === 1 ? tree.branches.get(selection[0]!) : undefined) ?? {}
  const inside = tree.branches.get(tree.parents.get(node?.id ?? '') ?? '')?.node.type
  const grouped = selection.some((id) => tree.branches.get(id)?.node.type === 'group')
  return (
    // Escape is for the field here, and does not clear the selection.
    <aside aria-label="Properties" onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation() }}>
      {scale && selection.length > 0 && <Scale scale={scale} fail={fail} />}
      {selection.length > 1 ? (
        <>
          <h2>{selection.length} layers</h2>
          <p className="acts"><button title="Ctrl+G" onClick={group}>Group</button>{grouped && <button title="Ctrl+Shift+G" onClick={ungroup}>Ungroup</button>}</p>
        </>
      ) : node ? (
        // A new form for another layer, so that a draft never ends up in the wrong one.
        <div key={node.id}>
          <h2>{node.type} <small>{node.id}</small></h2>
          {grouped && <p className="acts"><button title="Ctrl+Shift+G" onClick={ungroup}>Ungroup</button></p>}
          {fields(node, inside === 'group' ? inside : layoutOf(tree, node.id)).map(([key, field]) => (node.type === 'text' && field.kind === 'accents' ? (
            <Accents key={key} node={node} mark={mark} tokens={tree.tokens} styles={tree.styles} change={change} setPreview={setPreview} />
          ) : (
            <Row key={key} field={field} label={field.label} value={(saved as unknown as Record<string, unknown>)[key]} tokens={tree.tokens} styles={tree.styles}
              save={(value) => change(node.id, { [key]: value })}
              show={(value) => setPreview(value === null ? null : { id: node.id, props: { [key]: value } })}
              writing={node.type === 'text' && key === 'text' ? writing(node.id) : undefined} room={() => room(node.id)} around={field.kind === 'picture' ? { on: tracing, set: trace } : undefined}
              opened={(open) => setPainted((now) => [...now.filter((other) => other !== key), ...(open ? [key as Painted] : [])])} />
          )))}
        </div>
      ) : pen && look ? <PenLook pen={pen} look={look} set={setLook} tokens={tree.tokens} styles={tree.styles} fail={fail} />
        : <Design tokens={tree.tokens} styles={tree.styles} save={save} fail={fail} />}
      {tree.roots.length > 0 && <Export tree={tree} id={node?.id ?? null} hidden={selection.length > 1} run={run} />}
    </aside>
  )
})
