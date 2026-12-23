import { memo } from 'react'
import type { Branch, Tree } from './tree.ts'

type Select = (id: string) => void

const Layer = memo(function Layer({ branch, depth, selected, select }: { branch: Branch; depth: number; selected: string | null; select: Select }) {
  const { node, children } = branch
  return (
    <div>
      <button className="layer" aria-pressed={node.id === selected} style={{ paddingLeft: 12 + depth * 14 }} onClick={() => select(node.id)}>{node.name}</button>
      {children.map((c) => <Layer key={c.node.id} branch={c} depth={depth + 1} selected={selected} select={select} />)}
    </div>
  )
})

/** Not drawn again while something is dragged: only the preview changes then. */
export const Layers = memo(function Layers({ tree, selected, select }: { tree: Tree; selected: string | null; select: Select }) {
  return <nav aria-label="Layers">{tree.roots.map((branch) => <Layer key={branch.node.id} branch={branch} depth={0} selected={selected} select={select} />)}</nav>
})
