import type { CSSProperties } from 'react'
import type { Doc, Node } from '../core/schema.ts'

type Layout = 'none' | 'row' | 'column'
const FLEX = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', between: 'space-between' }

const token = (doc: Doc, v: string | number | undefined) =>
  typeof v === 'string' && v.startsWith('$') ? doc.tokens[v.slice(1)] : v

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

export function NodeView({ doc, id, parent = 'none' }: { doc: Doc; id: string; parent?: Layout }) {
  const node = doc.nodes[id]
  if (!node) return null
  const style: CSSProperties = { ...size(node, parent), opacity: node.opacity, boxSizing: 'border-box' }
  if (parent === 'none') Object.assign(style, { position: 'absolute', left: node.x, top: node.y })
  else style.position = 'relative'

  if (node.type === 'text') {
    Object.assign(style, {
      color: token(doc, node.color), fontFamily: `"${node.font}", system-ui, sans-serif`, fontSize: token(doc, node.size),
      fontWeight: node.weight, lineHeight: node.lineHeight, textAlign: node.textAlign,
      whiteSpace: node.w === 'hug' ? 'pre' : 'pre-wrap',
    })
    return <div data-id={id} style={style}>{node.text}</div>
  }
  if (node.type === 'vector') {
    const [, , vw, vh] = node.viewBox
    return (
      <svg data-id={id} viewBox={node.viewBox.join(' ')} overflow="visible"
        style={{ ...style, ...(node.w === 'hug' && { width: vw }), ...(node.h === 'hug' && { height: vh }) }}>
        <path d={node.path} fillRule={node.fillRule} fill={String(token(doc, node.fill) ?? 'none')}
          stroke={String(token(doc, node.stroke) ?? 'none')} strokeWidth={token(doc, node.strokeWidth)} />
      </svg>
    )
  }
  Object.assign(style, {
    background: token(doc, node.fill), borderRadius: token(doc, node.radius), padding: token(doc, node.padding),
    overflow: node.clip ? 'hidden' : 'visible',
    // Inset shadow, so a stroke never changes the layout.
    boxShadow: node.stroke && `inset 0 0 0 ${token(doc, node.strokeWidth)}px ${token(doc, node.stroke)}`,
    ...(node.layout !== 'none' && {
      display: 'flex', flexDirection: node.layout, gap: token(doc, node.gap),
      alignItems: FLEX[node.align], justifyContent: FLEX[node.justify],
    }),
  })
  return <div data-id={id} style={style}>{node.children.map((c) => <NodeView key={c} doc={doc} id={c} parent={node.layout} />)}</div>
}
