import { useRef, useState, type ReactNode } from 'react'
import { KEYS, READY, type Tool } from './draw.ts'
import { ICONS } from './Layers.tsx'

/** Lines in a box of 14 by 14, as in the layer list. */
const DRAWN: Record<Tool | 'image' | 'shapes', string> = {
  pencil: 'M2.5 11.5l.7-2.8 6.2-6.2 2.1 2.1-6.2 6.2zM8 3.9 10.1 6',
  brush: 'M12 2 6.6 7.4M6.4 7.3c-1.9-.2-2.6 1-2.7 2.3-.1 1.1-.8 1.8-1.7 2.1 2.4.8 5.8.2 5.7-2.7 0-.9-.6-1.6-1.3-1.7z',
  select: 'M3 2l8.5 4.2-3.7 1.2-1.6 3.6z',
  scale: 'M2 7.5h4.5V12H2zM2 5V2h10v10H9M6.5 7.5 9.5 4.5M7.2 4.5h2.3v2.3',
  frame: 'M2 2.5h10v9H2zM2 5h10',
  shapes: 'M2 2h6.5v6.5H2zM8.5 5.6a3.4 3.4 0 1 1-2.9 2.9',
  image: 'M2 2.5h10v9H2zM2 9.5l3-3 2.5 2.5 1.5-1.5 3 3M9 5.2v.1',
  rectangle: ICONS.rectangle, ellipse: ICONS.ellipse, line: ICONS.line, arrow: ICONS.arrow, text: ICONS.text,
}
const Icon = ({ of }: { of: keyof typeof DRAWN }) => <svg viewBox="0 0 14 14" aria-hidden="true"><path d={DRAWN[of]} /></svg>

const NAMES: Record<Tool | 'image', string> = {
  select: 'Select', scale: 'Scale', frame: 'Frame', rectangle: 'Rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', pencil: 'Pencil', brush: 'Brush', text: 'Text', image: 'Image',
}
const SHAPES = ['rectangle', 'ellipse', 'line', 'arrow'] as const, PENS = ['pencil', 'brush'] as const
const keyOf = (tool: Tool | 'image') => Object.entries(KEYS).find(([, other]) => other === tool)![0].toUpperCase()

/** A button that opens a list next to it. The list closes when something in it is chosen, or when the focus leaves it. */
export function Menu({ label, title, pressed = false, button, children }: { label: string; title?: string; pressed?: boolean; button: ReactNode; children: ReactNode }) {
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
  /** Several tools under one button, which shows the one that is on. */
  const some = (label: string, title: string, usual: keyof typeof DRAWN, tools: readonly Tool[]) => {
    const on = tools.find((other) => other === tool)
    return (
      <Menu label={label} title={title} pressed={on !== undefined} button={<><Icon of={on ?? usual} /><span>{on ? NAMES[on] : label}</span></>}>
        {tools.map((other) => <button key={other} onClick={() => choose(other)}><Icon of={other} /><span>{NAMES[other]}</span><small>{keyOf(other)}</small></button>)}
      </Menu>
    )
  }
  return (
    <div className="tools" role="toolbar" aria-label="Tools" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {one('select')}
      {one('scale')}
      <div className="pair">
        <div className="twice" onDoubleClick={again}>{one('frame')}</div>
        <Menu label="Ready frames" button={null}>
          {READY.map((size) => <button key={size.name} onClick={() => ready(size)}><span>{size.name}</span><small>{size.w} × {size.h}</small></button>)}
        </Menu>
      </div>
      {some('Shapes', 'Rectangle, ellipse, line and arrow', 'shapes', SHAPES)}
      {some('Draw', 'Pencil and brush', 'pencil', PENS)}
      {one('text')}
      {one('image')}
    </div>
  )
}
