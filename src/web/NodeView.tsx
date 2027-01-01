import { createContext, memo, use, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import type { Fill } from './generated/Fill.ts'
import type { Picture } from './generated/Picture.ts'
import type { Shape } from './generated/Shape.ts'
import { head, silhouette } from './arrow.ts'
import { pieces, type Look, type Writing } from './accents.ts'
import { axis, css, even } from './gradient.ts'
import type { New } from './draw.ts'
import { TILE } from './grain.ts'
import { adjusted, hole, SHIFTS } from './picture.ts'
import { boxShadow, needsBox } from './shadow.ts'
import { letters, padded, resolve, type Styles, type Tokens } from './token.ts'
import { needsSize, outline, sized } from './sized.ts'
import { stacked } from './upright.ts'
import { isHistory, isUndo, undoTyping } from './typing.ts'
import type { Branch } from './tree.ts'
import { isVeil, type Node, type TextNode } from './node.ts'

type Layout = 'none' | 'row' | 'column'
type Size = number | 'hug' | 'fill'
const FLEX = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', between: 'space-between' }

function size(node: Node, parent: Layout, tokens: Tokens): CSSProperties {
  const css: CSSProperties = { flexShrink: 0 }
  for (const [prop, axis] of [['w', 'row'], ['h', 'column']] as const) {
    // A line is as high as it is thick.
    const key = prop === 'w' ? 'width' : 'height', value = prop === 'h' && node.type === 'line' ? resolve(tokens, node.strokeWidth) as number : (node as { w: Size; h: Size })[prop]
    if (value === 'hug') css[key] = 'max-content'
    else if (value !== 'fill') css[key] = value
    else if (parent === axis) { css.flex = '1 1 0'; css[prop === 'w' ? 'minWidth' : 'minHeight'] = 0 }
    else if (parent === 'none') css[key] = '100%'
    else css.alignSelf = 'stretch'
  }
  return css
}

/** Only what is set, because each of these makes WebKit draw the layer apart from the others. */
const effects = ({ blur, rotation }: Node): CSSProperties => ({
  ...(blur && { filter: `blur(${blur}px)` }), ...(rotation && { rotate: `${rotation}deg` }),
})

export type TextEdit = {
  id: string
  /** Where it goes if it is new, and not in the design before something is typed. */
  fresh?: New
  /** What was typed so far, kept here in case the field has to be made again. Null as long as nothing was. */
  typed: string | null
  writing: Writing
  /** Ends it, with the new text or null to leave it as it was. */
  done: (text: string | null) => void
}
/** The text being edited in place. Read only by texts. Null in the hidden window that draws for agents. */
export const Editing = createContext<TextEdit | null>(null)

/** A text while it is edited. React does not control the value, so an agent's change does not take away what was typed. */
function TextField({ node, style, edit }: { node: TextNode; style: CSSProperties; edit: TextEdit }) {
  const field = useRef<HTMLTextAreaElement>(null), before = useRef(''), over = useRef(false)
  useLayoutEffect(() => {
    const el = field.current!
    // As the field has it, because it changes the ends of lines.
    before.current = el.value
    el.focus({ preventScroll: true })
    if (edit.typed === null) el.select()
    else el.value = edit.typed
  }, [edit])
  const finish = (text: string | null) => {
    if (over.current) return
    over.current = true
    edit.done(text === before.current ? null : text)
  }
  return (
    <textarea ref={field} data-id={node.id} className="typing" style={style} defaultValue={node.text} aria-label={node.name} spellCheck={false}
      onFocus={() => edit.writing.fresh()}
      onInput={(e) => { const { value, selectionEnd } = e.currentTarget; edit.typed = value; edit.writing.typing(value, selectionEnd, isHistory(e)) }}
      onSelect={({ currentTarget: { value, selectionStart: start, selectionEnd: end } }) => edit.writing.mark(value, { start, end })}
      onBlur={(e) => finish(e.currentTarget.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // The window's own keys, such as undo, are not for someone who is typing.
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') finish(null)
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) finish(e.currentTarget.value)
        else if (isUndo(e)) undoTyping(e)
      }} />
  )
}

/** "Inter Variable" is the font that comes with the app. */
const family = (font: string | undefined) => `"${font} Variable", "${font}", system-ui, sans-serif`

/** The words of a text, with those that look different in elements of their own. */
const wordsOf = (tokens: Tokens, { text, accents, direction }: TextNode, own?: CSSProperties): ReactNode => {
  const styled = (look: Look | undefined): CSSProperties | undefined => look && {
    ...(look.font && { fontFamily: family(look.font) }), fontWeight: look.weight, color: resolve(tokens, look.color) as string | undefined,
    ...(look.italic !== undefined && { fontStyle: look.italic ? 'italic' : 'normal' }), ...(look.color && own),
  }
  if (direction === 'upright') {
    return stacked(text, accents).map((group, i) => (group.length === 1 && group[0]!.space ? group[0]!.words : <span key={i} className="word">{group.map(({ words, look, space }, j) => (space ? words : <span key={j} className="cell" style={styled(look)}>{words}</span>))}</span>))
  }
  if (!accents.length) return text
  // Another font has another height, which would push the lines apart.
  return pieces(text, accents).map(({ words, look }, i) => (look ? <span key={i} style={{ ...styled(look), ...(look.font && { lineHeight: 0 }) }}>{words}</span> : words))
}

/** A gradient for the path of a vector. The box is that of the vector, so it looks as it does in CSS. */
function VectorGradient({ id, fill, box: [left, top, w, h], tokens }: { id: string; fill: Fill | undefined; box: number[]; tokens: Tokens }) {
  if (typeof fill !== 'object') return null
  const stops = even(tokens, fill.stops).map(({ at, color }, i) => <stop key={i} offset={at} stopColor={color} />)
  if (fill.type === 'radial') {
    const place = `translate(${left! + fill.x * w!} ${top! + fill.y * h!}) scale(${fill.radius * w!} ${fill.radius * h!})`
    return <radialGradient id={id} gradientUnits="userSpaceOnUse" cx={0} cy={0} r={1} gradientTransform={place}>{stops}</radialGradient>
  }
  const [[x1, y1], [x2, y2]] = axis(fill, w!, h!)
  return <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={left! + x1} y1={top! + y1} x2={left! + x2} y2={top! + y2}>{stops}</linearGradient>
}

/** What a frame is cut to, stretched to its box. */
const ClipShape = ({ id, shape: { path, viewBox: [left, top, w, h] } }: { id: string; shape: Shape }) => (
  <svg className="cut" aria-hidden="true"><clipPath id={id} clipPathUnits="objectBoundingBox"><path d={path} transform={`scale(${1 / w} ${1 / h}) translate(${-left} ${-top})`} /></clipPath></svg>
)

/** Fills the frame. Zooming is around the same point as the part that is shown, so that 0 and 1 stay the edges. */
function Photo({ picture }: { picture: Picture }) {
  const { x, y, zoom } = picture
  const part = `${x * 100}% ${y * 100}%`
  return (
    <div className="photo">
      <img src={adjusted(picture)} alt="" draggable={false} style={{ objectPosition: part, transformOrigin: part, ...(zoom !== 1 && { scale: String(zoom) }) }}
        onError={(e) => { e.currentTarget.parentElement!.dataset.missing = '' }} onLoad={(e) => { delete e.currentTarget.parentElement!.dataset.missing }} />
    </div>
  )
}

/** The part of a photo that lies over what is in the frame, with all that the frame has over its photo. */
function Front({ id, picture, children }: { id: string; picture: Picture; children: ReactNode }) {
  const own = useRef<HTMLDivElement>(null), { file, front, x, y, zoom } = picture
  useLayoutEffect(() => {
    const el = own.current!, place = () => outline(el)
    // It does not go up to what is around it, but it comes down from there.
    el.addEventListener('load', place, true)
    const stop = sized(el)
    return () => { stop?.(); el.removeEventListener('load', place, true) }
  }, [])
  useLayoutEffect(() => outline(own.current!), [file, front, x, y, zoom])
  return (
    <div ref={own} className="front" data-front={JSON.stringify({ file, front, x, y, zoom })} style={{ clipPath: `url(#front-${id})` }}>
      <svg className="cut" aria-hidden="true"><clipPath id={`front-${id}`} clipPathUnits="userSpaceOnUse"><path d={front!.path} /></clipPath>
        {hole(picture) && <clipPath id={`under-${id}`} clipPathUnits="userSpaceOnUse">{SHIFTS.map((_, i) => <path key={i} clipRule="evenodd" />)}</clipPath>}</svg>
      <Photo key={picture.file} picture={picture} />
      {children}
    </div>
  )
}

/** Over all that a frame or shape is itself, and under what is in the frame. */
const Grain = ({ node: { grain, grainSize } }: { node: { grain: number; grainSize: number } }) => (grain ? <div className="grain" style={{ opacity: grain, backgroundSize: `${TILE * grainSize}px` }} /> : null)

/** Draws a node and what is inside it. Skipped when none of that changed: see tree.ts. */
export const NodeView = memo(function NodeView({ branch, tokens, styles, parent = 'none' }: { branch: Branch; tokens: Tokens; styles: Styles; parent?: Layout }) {
  const { node, children } = branch, blend = node.blend === 'normal' ? undefined : node.blend
  const place: CSSProperties = { ...size(node, parent, tokens), ...(parent === 'none' ? { position: 'absolute', left: node.x, top: node.y } : { position: 'relative' }) }
  const own = { 'data-id': node.id, 'data-turned': node.rotation ? '' : undefined }
  const measured = needsSize(node) ? { ref: sized, 'data-sized': '' } : {}
  const style: CSSProperties = { ...(!blend && place), opacity: node.opacity, boxSizing: 'border-box', ...effects(node), ...(blend && { position: 'relative', minWidth: 0, minHeight: 0, pointerEvents: 'auto' }) }
  // A box around the layer that only blends. On the layer itself, WebKit forgets to blend over glass when it is also blurred or turned.
  // A press goes through it to what is seen there, because the layer can be turned or cut to a shape and the box is not.
  const mixed = (layer: ReactNode, more: CSSProperties = {}) => (blend ? <div style={{ ...place, ...more, display: 'grid', mixBlendMode: blend, pointerEvents: 'none' }}>{layer}</div> : layer)

  if (node.type === 'text') {
    const { font, size, weight, lineHeight, letterSpacing, italic } = letters(styles, node), down = node.direction !== 'across'
    Object.assign(style, {
      fontFamily: family(font),
      color: resolve(tokens, typeof node.color === 'object' ? node.color.stops[0]!.color : node.color),
      fontSize: resolve(tokens, size),
      fontWeight: weight, lineHeight, ...(letterSpacing && { letterSpacing: `${letterSpacing}em` }), ...(italic && { fontStyle: 'italic' }), textAlign: node.textAlign,
      whiteSpace: (down ? node.h : node.w) === 'hug' ? 'pre' : 'pre-wrap',
      // A field can only have its letters turned, so upright ones are too while they are edited.
      ...(down && { writingMode: 'vertical-rl', textOrientation: 'sideways' }),
      ...(node.direction === 'upright' && { '--cell': `${1 + (letterSpacing ?? 0)}em`, '--line': `${lineHeight}em` }),
    })
    const edit = use(Editing)
    if (edit?.id === node.id) return <TextField node={node} style={{ ...style, ...place }} edit={edit} />
    // The letters are cut out of a gradient, which has to be larger than the box for those that reach outside it.
    const words = typeof node.color === 'object' ? (
      <>
        <span {...measured} className="letters" style={{ backgroundImage: css(tokens, node.color, '1em') }}>{wordsOf(tokens, node, { visibility: 'hidden' })}</span>
        {/* Words with a color of their own are in a second copy, or the gradient would be seen through and around them. */}
        {node.accents.some(({ color }) => color) && <span className="over" aria-hidden="true">{wordsOf(tokens, node)}</span>}
      </>
    ) : wordsOf(tokens, node)
    // The box around it has its direction, or WebKit gives it the width of a text that does not wrap.
    // Drawn anew when only a color in it changes. WebKit would leave the ends of slanted letters, which stick out of their word.
    return mixed(<div key={node.accents.map(({ color }) => resolve(tokens, color)).join()} {...own} data-text="" data-down={down ? node.direction : undefined} style={style}>{words}</div>, down ? { writingMode: 'vertical-rl' } : {})
  }
  if (node.type === 'vector') {
    const [, , vw, vh] = node.viewBox
    const paint = (prop: 'fill' | 'stroke') => (typeof node[prop] === 'object' ? `url(#paint-${prop}-${node.id})` : String(resolve(tokens, node[prop]) ?? 'none'))
    const hug = { ...(node.w === 'hug' && { width: vw }), ...(node.h === 'hug' && { height: vh }) }
    return mixed(
      <svg {...own} viewBox={node.viewBox.join(' ')} overflow="visible" style={{ ...style, ...(blend ? { width: '100%', height: '100%' } : hug) }}>
        {(['fill', 'stroke'] as const).map((prop) => <VectorGradient key={prop} id={`paint-${prop}-${node.id}`} fill={node[prop]} box={node.viewBox} tokens={tokens} />)}
        <path d={node.path} fillRule={node.fillRule} fill={paint('fill')} stroke={paint('stroke')} strokeWidth={resolve(tokens, node.strokeWidth)} strokeLinecap={node.strokeCap} strokeLinejoin={node.strokeCap === 'round' ? 'round' : undefined} />
      </svg>, hug,
    )
  }
  const stroke = (node.type === 'frame' || node.type === 'shape') && needsBox(node) && <div className="stroke"><div style={{ background: css(tokens, node.stroke), padding: resolve(tokens, node.strokeWidth) }} /></div>
  if (node.type === 'shape') {
    const radius = node.kind === 'ellipse' ? '50%' : resolve(tokens, node.radius)
    return mixed(<div {...own} {...measured} style={{ ...style, background: css(tokens, node.fill), borderRadius: radius, boxShadow: boxShadow(node, tokens) }}>{stroke}<Grain node={node} /></div>)
  }
  if (node.type === 'line') {
    const thick = resolve(tokens, node.strokeWidth) as number, cut = silhouette(thick, node.start === 'arrow', node.end === 'arrow'), high = cut ? head(thick).h : thick
    return mixed(<div {...own} className="line" style={style}><b {...measured} style={{ top: (thick - high) / 2, height: high, background: css(tokens, node.stroke), clipPath: cut }} /></div>)
  }
  // Between the layers in it, a press goes to what is behind it.
  if (node.type === 'group') return mixed(<div {...own} data-group="" style={{ ...style, pointerEvents: 'none' }}>{children.map((c) => <NodeView key={c.node.id} branch={c} tokens={tokens} styles={styles} />)}</div>)
  const shape = typeof node.clip === 'object' ? node.clip : null
  const inside: CSSProperties = {
    background: css(tokens, node.fill), borderRadius: resolve(tokens, node.radius), padding: padded(tokens, node.padding),
    // Not `hidden`, which the browser scrolls to follow someone typing.
    overflow: node.clip === true ? 'clip' : 'visible', boxShadow: boxShadow(node, tokens),
    ...(shape && { clipPath: `url(#clip-${node.id})` }), ...(node.glass && { backdropFilter: `blur(${node.glass}px)` }),
    ...(node.layout !== 'none' && {
      display: 'flex', flexDirection: node.layout, gap: resolve(tokens, node.gap),
      alignItems: FLEX[node.align], justifyContent: FLEX[node.justify],
    }),
  }
  const under = (
    <>
      {node.picture && <Photo key={node.picture.file} picture={node.picture} />}
      {stroke}
      <Grain node={node} />
    </>
  )
  const content = (
    <>
      {shape && <ClipShape id={`clip-${node.id}`} shape={shape} />}
      {node.picture && hole(node.picture) ? <div className="under" style={{ clipPath: `url(#under-${node.id})` }}>{under}</div> : under}
      {children.map((c) => <NodeView key={c.node.id} branch={c} tokens={tokens} styles={styles} parent={c.node.free ? 'none' : node.layout} />)}
      {node.picture?.front && <Front id={node.id} picture={node.picture}>{stroke}<Grain node={node} /></Front>}
    </>
  )
  // CSS blurs an element before it cuts it, which leaves hard edges. So what is cut is in a box that is blurred.
  // Grain over a whole screen would else catch every press that is meant for what is seen through it.
  const presses: CSSProperties = isVeil(node) ? { pointerEvents: 'none' } : {}
  if (shape && node.blur && !node.glass) return mixed(<div {...own} {...measured} style={{ ...style, display: 'grid', pointerEvents: 'none' }}><div style={{ ...inside, position: 'relative', boxSizing: 'border-box', minWidth: 0, minHeight: 0, pointerEvents: 'auto', ...presses }}>{content}</div></div>)
  return mixed(<div {...own} {...measured} data-glass={node.glass || undefined} style={{ ...style, ...inside, ...presses }}>{content}</div>)
})
