import { useRef, useState, type ReactNode } from 'react'
import { KEYS, READY, type Tool } from './draw.ts'
import { ICONS } from './Layers.tsx'

/** Lines in a box of 14 by 14, as in the layer list. */
const DRAWN: Record<Tool | 'image' | 'shapes', string> = {
  select: 'M3 2l8.5 4.2-3.7 1.2-1.6 3.6z',
  frame: 'M2 2.5h10v9H2zM2 5h10',
  shapes: 'M2 2h6.5v6.5H2zM8.5 5.6a3.4 3.4 0 1 1-2.9 2.9',
  image: 'M2 2.5h10v9H2zM2 9.5l3-3 2.5 2.5 1.5-1.5 3 3M9 5.2v.1',
  rectangle: ICONS.rectangle, ellipse: ICONS.ellipse, line: ICONS.line, arrow: ICONS.arrow, text: ICONS.text,
}
const Icon = ({ of }: { of: keyof typeof DRAWN }) => <svg viewBox="0 0 14 14" aria-hidden="true"><path d={DRAWN[of]} /></svg>

const NAMES: Record<Tool | 'image', string> = {
  select: 'Select', frame: 'Frame', rectangle: 'Rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', text: 'Text', image: 'Image',
}
const SHAPES = ['rectangle', 'ellipse', 'line', 'arrow'] as const
const keyOf = (tool: Tool | 'image') => Object.entries(KEYS).find(([, other]) => other === tool)![0].toUpperCase()

/** A button that opens a list above it. The list closes when something in it is chosen, or when the focus leaves it. */
function Menu({ label, title, pressed = false, button, children }: { label: string; title?: string; pressed?: boolean; button: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false), opener = useRef<HTMLButtonElement>(null)
  // The focus first, so that it is not in something that goes away.
  const close = () => { opener.current?.focus(); setOpen(false) }
  return (
    <div className="opens" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}
      onKeyDown={(e) => { if (open && e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <button ref={opener} aria-label={label} title={title ?? label} aria-expanded={open} data-on={pressed || undefined} onClick={() => setOpen(!open)}>
        {button}<svg className="more" viewBox="0 0 8 8" aria-hidden="true"><path d="M1.5 5 4 2.5 6.5 5" /></svg>
      </button>
      {open && <div className="menu" onClick={close}>{children}</div>}
    </div>
  )
}

type Props = {
  tool: Tool
  choose: (tool: Tool | 'image') => void
  /** Adds a frame of a usual size. */
  ready: (size: (typeof READY)[number]) => void
  /** Adds a frame next to the one that the user works in. */
  again: () => void
}

/** The tools at the bottom of the canvas. */
export function Toolbar({ tool, choose, ready, again }: Props) {
  const one = (which: Tool | 'image') => (
    <button aria-label={NAMES[which]} title={`${NAMES[which]} (${keyOf(which)})${which === 'frame' ? '. Double-click for another one next to yours' : ''}`} aria-pressed={which === 'image' ? undefined : tool === which} data-on={tool === which || undefined} onClick={() => choose(which)}>
      <Icon of={which} /><span>{NAMES[which]}</span>
    </button>
  )
  const shape = SHAPES.find((other) => other === tool)
  return (
    <div className="tools" role="toolbar" aria-label="Tools" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {one('select')}
      <div className="pair">
        <div className="twice" onDoubleClick={again}>{one('frame')}</div>
        <Menu label="Ready frames" button={null}>
          {READY.map((size) => <button key={size.name} onClick={() => ready(size)}><span>{size.name}</span><small>{size.w} × {size.h}</small></button>)}
        </Menu>
      </div>
      <Menu label="Shapes" title="Rectangle, ellipse, line and arrow" pressed={shape !== undefined} button={<><Icon of={shape ?? 'shapes'} /><span>{shape ? NAMES[shape] : 'Shapes'}</span></>}>
        {SHAPES.map((other) => <button key={other} onClick={() => choose(other)}><Icon of={other} /><span>{NAMES[other]}</span><small>{keyOf(other)}</small></button>)}
      </Menu>
      {one('text')}
      {one('image')}
    </div>
  )
}
