import { memo } from 'react'
import type { Tree } from './tree.ts'

export const Panel = memo(function Panel({ tree, selected }: { tree: Tree; selected: string | null }) {
  const node = selected ? tree.branches.get(selected)?.node : undefined
  return (
    <aside aria-label="Properties">
      {node ? <dl>{Object.entries(node).filter(([k]) => k !== 'children').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd></div>)}</dl>
        : <p>Select a layer to see its properties.</p>}
    </aside>
  )
})
