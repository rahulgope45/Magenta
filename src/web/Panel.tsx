import { memo, type Dispatch, type SetStateAction } from 'react'
import type { Range } from './accents.ts'
import { Accents, type Mark } from './Accents.tsx'
import type { Painted } from './Canvas.tsx'
import { Design } from './Design.tsx'
import type { Change, Fail, Save } from './Editor.tsx'
import { fields } from './fields.ts'
import { Row } from './Row.tsx'
import { layoutAround, type Preview, type Tree } from './tree.ts'

type Props = { tree: Tree; selected: string | null; change: Change; setPreview: (preview: Preview | null) => void; setPainted: Dispatch<SetStateAction<readonly Painted[]>>; mark: Mark | null; setMark: (id: string, text: string, range: Range) => void; save: Save; fail: Fail }

export const Panel = memo(function Panel({ tree, selected, change, setPreview, setPainted, mark, setMark, save, fail }: Props) {
  const node = selected ? tree.branches.get(selected)?.node : undefined
  return (
    // Escape is for the field here, and does not clear the selection.
    <aside aria-label="Properties" onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation() }}>
      {node ? (
        // A new form for another layer, so that a draft never ends up in the wrong one.
        <div key={node.id}>
          <h2>{node.type} <small>{node.id}</small></h2>
          {fields(node, layoutAround(tree, node.id)).map(([key, field]) => (node.type === 'text' && field.kind === 'accents' ? (
            <Accents key={key} node={node} mark={mark} tokens={tree.tokens} styles={tree.styles} change={change} setPreview={setPreview} />
          ) : (
            <Row key={key} field={field} label={field.label} value={(node as Record<string, unknown>)[key]} tokens={tree.tokens} styles={tree.styles}
              save={(value) => change(node.id, { [key]: value })}
              show={(value) => setPreview(value === null ? null : { id: node.id, props: { [key]: value } })}
              mark={node.type === 'text' && key === 'text' ? (range) => setMark(node.id, node.text, range) : undefined}
              opened={(open) => setPainted((now) => [...now.filter((other) => other !== key), ...(open ? [key as Painted] : [])])} />
          )))}
        </div>
      ) : <Design tokens={tree.tokens} styles={tree.styles} save={save} fail={fail} />}
    </aside>
  )
})
