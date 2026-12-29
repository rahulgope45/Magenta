import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { add, angled, css, drop, MAX_STOPS, pointed, shift, turnInto, type Kind } from './gradient.ts'
import type { Fill } from './generated/Fill.ts'
import type { Gradient } from './generated/Gradient.ts'
import type { Stop } from './generated/Stop.ts'
import { Picker, usePoint } from './Picker.tsx'
import { Row } from './Row.tsx'
import type { Styles, Tokens } from './token.ts'
import { leaveField } from './typing.ts'

const KINDS: [Kind, string][] = [['color', 'Color'], ['linear', 'Linear gradient'], ['radial', 'Radial gradient']]
export const kindOf = (fill: Fill | undefined): Kind => (typeof fill === 'object' ? fill.type : 'color')
export const nameOf = (fill: Fill) => new Map(KINDS).get(kindOf(fill))!

const NO_STYLES: Styles = {}
const LINEAR = [['angle', 'Angle']], RADIAL = [['x', 'X'], ['y', 'Y'], ['radius', 'Radius']]
/** The fields of a gradient between two points, and which part of which point each is. */
const POINTS = [['from', 0, 'Start X'], ['from', 1, 'Start Y'], ['to', 0, 'End X'], ['to', 1, 'End Y']] as const
const WAYS = ['angle', 'two points'] as const

type HandleProps = { label: string; at: number; color: string; chosen: boolean; choose: () => void; move: (at: number) => void; end: (keep: boolean) => void; remove: () => void }

/** One color on the bar, to drag along it. */
function Handle({ label, at, color, chosen, choose, move, end, remove }: HandleProps) {
  const { onPointerDown, onKeyDown, ...handlers } = usePoint({ at: { x: at, y: 0 }, flat: true, held: true, move: ({ x }) => move(x), end })
  return (
    <span className="stop" role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at * 100)} aria-valuetext={`${Math.round(at * 100)}%`}
      data-chosen={chosen || undefined} style={{ left: `${at * 100}%`, background: color }} {...handlers} onFocus={choose}
      onPointerDown={(e) => { e.stopPropagation(); leaveField(); choose(); onPointerDown(e) }}
      onKeyDown={(e) => {
        if (e.key !== 'Delete' && e.key !== 'Backspace') return onKeyDown(e)
        e.preventDefault()
        // By the time the window hears it, this handle can be gone, and the key would seem to be for the layer.
        e.stopPropagation()
        if (!e.repeat) remove()
      }} />
  )
}

type Props = { id: string; label: string; value: Fill | undefined; tokens: Tokens; save: (value: unknown) => Promise<boolean>; show: (value: unknown) => void; opened?: ((open: boolean) => void) | undefined; room?: (() => { w: number; h: number }) | undefined; close: () => void }

/** Edits a color or a gradient, and turns one into the other. */
export function FillEditor({ id, label, value, tokens, save, show, opened, room, close }: Props) {
  const hear = useRef(opened)
  useEffect(() => { hear.current = opened })
  useEffect(() => { hear.current?.(true); return () => hear.current?.(false) }, [])
  /** What is being changed, until it is saved and on screen. */
  const [draft, setDraft] = useState<Fill | null>(null), now = draft ?? value
  const [chosen, setChosen] = useState(0)
  /** What is drawn on the canvas and not on its way to be saved, such as during a drag. */
  const loose = useRef(false), away = useRef(show), newest = useRef(now)
  useLayoutEffect(() => { away.current = show; newest.current = now })
  // An agent can delete the layer during a drag.
  useEffect(() => () => { if (loose.current) away.current(null) }, [])
  const box = useRef<HTMLDivElement>(null), refocus = useRef(false)
  // The one that was removed had the focus. Without it, the next Delete would be for the layer.
  useLayoutEffect(() => {
    if (!refocus.current) return
    refocus.current = false
    box.current!.querySelector<HTMLElement>('.stop[data-chosen]')?.focus()
  })
  const look = (next: Fill | null) => { loose.current = next !== null; setDraft(next); show(next) }
  const keep = async (next: Fill) => {
    loose.current = false
    setDraft(next)
    const worked = await save(next)
    // Unless the user is already changing something else.
    setDraft((other) => (other === next ? null : other))
    return worked
  }
  const gradient = (fill: Gradient) => {
    const { stops } = fill, i = Math.min(chosen, stops.length - 1), stop = stops[i]!
    const having = (stops: Stop[]): Gradient => ({ ...fill, stops })
    const remove = (i: number) => {
      const fewer = drop(stops, i)
      if (fewer === stops) return
      refocus.current = true
      setChosen(Math.max(0, i - 1))
      void keep(having(fewer))
    }
    return (
      <>
        <div className="bar" data-track="" title={stops.length < MAX_STOPS ? 'Press to add a color' : undefined}
          style={{ '--paint': css(tokens, { type: 'linear', angle: 90, stops }) } as CSSProperties}
          onPointerDown={(e) => {
            if (e.button !== 0 || stops.length >= MAX_STOPS) return
            leaveField()
            const now = newest.current, box = e.currentTarget.getBoundingClientRect()
            if (typeof now !== 'object') return
            const [more, i] = add(tokens, now.stops, (e.clientX - box.left) / box.width)
            setChosen(i)
            void keep({ ...now, stops: more })
          }}>
          {stops.map((stop, other) => (
            <Handle key={other} label={`${label}: place of color ${other + 1}`} at={stop.at} color={css(tokens, stop.color)!} chosen={other === i} choose={() => setChosen(other)}
              move={(at) => look(having(shift(stops, other, at)))} end={(kept) => (kept && draft ? void keep(draft) : look(null))} remove={() => remove(other)} />
          ))}
        </div>
        <Row key={i} open field={{ kind: 'color', label: `Color ${i + 1}` }} label={`${label} color ${i + 1}`} value={stop.color} tokens={tokens} styles={NO_STYLES}
          // A color cannot be left out, and Rust says so for an empty one.
          save={(color) => keep(having(stops.with(i, { ...stop, color: String(color ?? '') })))}
          show={(color) => look(color === null ? null : having(stops.with(i, { ...stop, color: color as string })))}>
          <button aria-label={`${label}: remove color ${i + 1}`} title="Remove" disabled={stops.length === 2} onClick={() => remove(i)}>×</button>
        </Row>
        {fill.type === 'linear' && (
          <Row field={{ kind: 'choice', label: 'Goes by', options: WAYS }} label={`${label} goes by`} value={WAYS[fill.from ? 1 : 0]} tokens={tokens} styles={NO_STYLES}
            save={(way) => { const { w, h } = room?.() ?? { w: 1, h: 1 }; return keep((way === WAYS[1] ? pointed : angled)(fill, w || 1, h || 1)) }} show={() => {}} />
        )}
        {fill.type === 'linear' && fill.from && fill.to ? POINTS.map(([end, i, name]) => (
          <Row key={name} field={{ kind: 'number', label: name }} label={`${label} ${name.toLowerCase()}`} value={fill[end]![i]} tokens={tokens} styles={NO_STYLES}
            save={(next) => keep({ ...fill, [end]: fill[end]!.with(i, (next ?? 0) as number) } as Gradient)} show={() => {}} />
        )) : (fill.type === 'linear' ? LINEAR : RADIAL).map(([key, name]) => (
          <Row key={key} field={{ kind: 'number', label: name! }} label={`${label} ${name!.toLowerCase()}`} value={(fill as Record<string, unknown>)[key!]} tokens={tokens} styles={NO_STYLES}
            // Without a value it gets the default, which only Rust knows.
            save={(next) => keep({ ...fill, [key!]: next ?? undefined } as Gradient)} show={() => {}} />
        ))}
      </>
    )
  }
  return (
    <div ref={box} id={id} className="fill" role="group" aria-label={`${label}: color or gradient`}
      onKeyDown={(e) => { if (e.key === 'Escape' && !(e.target as Element).matches('input, select')) close() }}>
      <select aria-label={`${label}: type`} value={kindOf(now)} onChange={(e) => void keep(turnInto(tokens, now, e.currentTarget.value as Kind))}>
        {KINDS.map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
      </select>
      {typeof now === 'object' ? gradient(now) : <Picker label={label} color={css(tokens, now) ?? ''} save={save} show={show} close={close} />}
    </div>
  )
}
