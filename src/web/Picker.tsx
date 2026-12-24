import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { channels, pick, read, write, type Channel, type Hsva } from './color.ts'
import { Typed } from './Row.tsx'

type Point = { x: number; y: number }
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const within = (n: number) => Math.min(1, Math.max(0, n))

type PointProps = {
  /** From 0 to 1, from the left and from the top. */
  at: Point
  /** Only from left to right. */
  flat: boolean
  /** The point is held where it was pressed, instead of coming to the pointer. A press alone then changes nothing. */
  held?: boolean
  move: (to: Point) => void
  /** Keeps what `move` came to, or goes back for false. */
  end: (keep: boolean) => void
}

/**
 * For something to drag a point on, or to move it with the arrow keys. One drag, or one key held down, is one change.
 * The box it moves in is the nearest `data-track`.
 */
export function usePoint({ at, flat, held = false, move, end }: PointProps) {
  const pressed = useRef(false), keyed = useRef(false), frame = useRef(0), latest = useRef<Point>(at), moved = useRef(false), grip = useRef<Point>({ x: 0, y: 0 })
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  // A drag can end before the last movement is drawn, and `end` then needs what comes after it.
  const newest = useRef({ move, end })
  useLayoutEffect(() => { newest.current = { move, end } })
  const point = (e: PointerEvent) => {
    const box = e.currentTarget.closest('[data-track]')!.getBoundingClientRect()
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height }
  }
  const follow = (e: PointerEvent) => {
    const { x, y } = point(e)
    latest.current = { x: within(x + grip.current.x), y: within(y + grip.current.y) }
    moved.current = true
  }
  const stop = (keep: boolean) => {
    if (!pressed.current && !keyed.current) return
    cancelAnimationFrame(frame.current)
    if (keep && pressed.current && moved.current) flushSync(() => move(latest.current))
    pressed.current = keyed.current = false
    newest.current.end(keep)
  }
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return
      stop(true)
      e.currentTarget.setPointerCapture(e.pointerId)
      pressed.current = true
      moved.current = false
      const { x, y } = point(e)
      grip.current = held ? { x: at.x - x, y: at.y - y } : { x: 0, y: 0 }
      if (held) return
      follow(e)
      move(latest.current)
    },
    onPointerMove: (e: PointerEvent) => {
      if (!pressed.current) return
      follow(e)
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(() => newest.current.move(latest.current))
    },
    onPointerUp: (e: PointerEvent) => { if (!pressed.current) return; if (moved.current) follow(e); stop(true) },
    onLostPointerCapture: () => { if (pressed.current) stop(false) },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (pressed.current || keyed.current)) { e.stopPropagation(); return stop(false) }
      const arrow = ARROWS[e.key]
      if (!arrow || pressed.current || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      // On a slider, up means more.
      const [x, y] = flat ? [arrow[0] - arrow[1], 0] : arrow, step = e.shiftKey ? 0.1 : 0.01
      keyed.current = true
      move({ x: within(at.x + x * step), y: within(at.y + y * step) })
    },
    onKeyUp: (e: KeyboardEvent) => { if (ARROWS[e.key] && keyed.current) stop(true) },
    onBlur: () => stop(!pressed.current),
  }
}

type TrackProps = Omit<PointProps, 'flat'> & {
  kind: 'area' | 'hue' | 'clear'
  label: string
  /** What a screen reader says. */
  text: string
  color: string
}

function Track({ kind, label, text, at, color, move, end }: TrackProps) {
  const handlers = usePoint({ at, flat: kind !== 'area', move, end })
  return (
    <div className={`track ${kind}`} data-track="" role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at.x * 100)} aria-valuetext={text}
      style={{ '--color': color } as CSSProperties} {...handlers}>
      <i style={{ left: `${at.x * 100}%`, top: kind === 'area' ? `${at.y * 100}%` : '50%' }} />
    </div>
  )
}

const NUMBERS: [Channel, string, string][] = [['r', 'R', 'red'], ['g', 'G', 'green'], ['b', 'B', 'blue'], ['a', '%', 'opacity']]

type Props = { id?: string; label: string; color: string; save: (value: unknown) => Promise<boolean>; show: (value: unknown) => void; close: () => void }

/** Chooses a color in the panel itself. The hex code is in the field above it. */
export function Picker({ id, label, color, save, show, close }: Props) {
  /** The last color chosen here. It knows the hue of a gray, which the hex code does not. */
  const [last, setLast] = useState(() => read(color))
  /** What is being chosen, until it is saved and on screen. */
  const [draft, setDraft] = useState<Hsva | null>(null), moving = useRef<Hsva | null>(null)
  /** The color before the drag. During one, `color` can already be the preview. */
  const from = useRef(color)
  const same = write(last) === (color && write(read(color)))
  const now = draft ?? (same ? last : read(color, last)), { h, s, v, a } = now

  const away = useRef(show)
  useEffect(() => { away.current = show })
  // An agent can delete the layer during a drag.
  useEffect(() => () => { if (moving.current) away.current(null) }, [])

  const move = (next: Hsva) => {
    if (!moving.current) from.current = color
    moving.current = next
    setDraft(next)
    show(write(next))
  }
  const keep = async (next: Hsva) => {
    const before = moving.current ? from.current : color
    moving.current = null
    setLast(next)
    if (before && write(next) === write(read(before))) { setDraft(null); show(null); return true }
    setDraft(next)
    const worked = await save(write(next))
    // Unless the user is already choosing something else.
    setDraft((other) => (other === next ? null : other))
    return worked
  }
  const end = (kept: boolean) => {
    const next = moving.current
    if (!next) return
    if (kept) return void keep(next)
    moving.current = null
    setDraft(null)
    show(null)
  }
  const numbers = channels(now), solid = write({ ...now, a: 1 })
  return (
    <div id={id} className="picker" role="group" aria-label={`${label}: color`} onKeyDown={(e) => {
      if (e.key !== 'Escape' || e.target instanceof HTMLInputElement) return
      e.stopPropagation()
      close()
    }}>
      <Track kind="area" label={`${label}: saturation and brightness`} text={`Saturation ${Math.round(s * 100)}%, brightness ${Math.round(v * 100)}%`}
        at={{ x: s, y: 1 - v }} color={write({ h, s: 1, v: 1, a: 1 })} move={({ x, y }) => move({ ...now, s: x, v: 1 - y })} end={end} />
      <Track kind="hue" label={`${label}: hue`} text={`${Math.round(h)} degrees`} at={{ x: h / 360, y: 0 }} color={solid} move={({ x }) => move({ ...now, h: x * 360 })} end={end} />
      <Track kind="clear" label={`${label}: opacity`} text={`${numbers.a}%`} at={{ x: a, y: 0 }} color={solid} move={({ x }) => move({ ...now, a: x })} end={end} />
      <div className="numbers">
        {NUMBERS.map(([channel, short, long]) => (
          <label key={channel}>
            <Typed field={{ kind: 'number', label: short }} label={`${label}: ${long}`} value={numbers[channel]}
              save={async (value) => { const next = pick(now, channel, value); return next !== null && keep(next) }} />
            <span aria-hidden="true">{short}</span>
          </label>
        ))}
      </div>
    </div>
  )
}
