import { memo, type CSSProperties } from 'react'
import type { Node } from './generated/Node.ts'
import { boxShadow } from './shadow.ts'
import { resolve, type Tokens } from './token.ts'
import type { Branch } from './tree.ts'

type Layout = 'none' | 'row' | 'column'
const FLEX = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', between: 'space-between' }

function size(node: Node, parent: Layout): CSSProperties {
  const css: CSSProperties = { flexShrink: 0 }
  for (const [prop, axis] of [['w', 'row'], ['h', 'column']] as const) {
    const key = prop === 'w' ? 'width' : 'height', value = node[prop]
    if (value === 'hug') css[key] = 'max-content'
    else if (value !== 'fill') css[key] = value
    else if (parent === axis) { css.flex = '1 1 0'; css[prop === 'w' ? 'minWidth' : 'minHeight'] = 0 }
    else if (parent === 'none') css[key] = '100%'
    else css.alignSelf = 'stretch'
  }
  return css
}

/** Draws a node and what is inside it. Skipped when none of that changed: see tree.ts. */
export const NodeView = memo(function NodeView({ branch, tokens, parent = 'none' }: { branch: Branch; tokens: Tokens; parent?: Layout }) {
  const { node, children } = branch
  const style: CSSProperties = { ...size(node, parent), opacity: node.opacity, boxSizing: 'border-box' }
  if (parent === 'none') Object.assign(style, { position: 'absolute', left: node.x, top: node.y })
  else style.position = 'relative'

  if (node.type === 'text') {
    Object.assign(style, {
      // "Inter Variable" is the font that comes with the app.
      fontFamily: `"${node.font} Variable", "${node.font}", system-ui, sans-serif`,
      color: resolve(tokens, node.color), fontSize: resolve(tokens, node.size),
      fontWeight: node.weight, lineHeight: node.lineHeight, textAlign: node.textAlign,
      whiteSpace: node.w === 'hug' ? 'pre' : 'pre-wrap',
    })
    return <div data-id={node.id} style={style}>{node.text}</div>
  }
  if (node.type === 'vector') {
    const [, , vw, vh] = node.viewBox
    return (
      <svg data-id={node.id} viewBox={node.viewBox.join(' ')} overflow="visible"
        style={{ ...style, ...(node.w === 'hug' && { width: vw }), ...(node.h === 'hug' && { height: vh }) }}>
        <path d={node.path} fillRule={node.fillRule} fill={String(resolve(tokens, node.fill) ?? 'none')}
          stroke={String(resolve(tokens, node.stroke) ?? 'none')} strokeWidth={resolve(tokens, node.strokeWidth)} />
      </svg>
    )
  }
  Object.assign(style, {
    background: resolve(tokens, node.fill), borderRadius: resolve(tokens, node.radius), padding: resolve(tokens, node.padding),
    overflow: node.clip ? 'hidden' : 'visible', boxShadow: boxShadow(node, tokens),
    ...(node.layout !== 'none' && {
      display: 'flex', flexDirection: node.layout, gap: resolve(tokens, node.gap),
      alignItems: FLEX[node.align], justifyContent: FLEX[node.justify],
    }),
  })
  return <div data-id={node.id} style={style}>{children.map((c) => <NodeView key={c.node.id} branch={c} tokens={tokens} parent={node.layout} />)}</div>
})
