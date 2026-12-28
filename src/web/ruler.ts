import type { Tree } from './tree.ts'

/** How wide the rulers are. */
export const RULER = 20

type Key = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>
/** Shift+R shows or hides the rulers. By the letter, as for the tools, because keyboards have it in different places. */
export const isRulerKey = ({ key, ctrlKey, metaKey, shiftKey, altKey }: Key) => shiftKey && !(ctrlKey || metaKey || altKey) && key.toLowerCase() === 'r'
/** How far apart two numbers are at least, and how much of the ruler a number can need. */
const APART = 60, ROOM = 40
/** Between the line of a number and the number. */
const GAP = 3

/** The lines on a ruler, in pixels of the screen. The long ones have a number. `zero` is where 0 is. */
export function ticks(zero: number, zoom: number, length: number): { at: number; value: number | null }[] {
  let step = 1
  // 1, 2, 5, 10, 20, 50 and so on.
  for (let i = 0; step * zoom < APART; i++) step = [1, 2, 5][i % 3]! * 10 ** Math.floor(i / 3)
  // Never less than a pixel of the design.
  const part = Math.max(1, String(step).startsWith('2') ? step / 4 : step / 5), all = []
  // A number that begins before the ruler can still end on it.
  for (let i = Math.ceil((-ROOM - zero) / zoom / part); zero + i * part * zoom <= length; i++) {
    const value = i * part + 0
    all.push({ at: zero + value * zoom, value: value % step === 0 ? value : null })
  }
  return all
}

/** The frame at the top level that all of these are in. The rulers count from there, because that is where a design is aligned. */
export function screenAround(tree: Tree, ids: readonly string[]): string | null {
  const around = (id: string): string | null => { const outer = tree.parents.get(id) ?? null; return outer === null ? null : around(outer) ?? outer }
  const [screen = null, ...others] = new Set(ids.map(around))
  const node = tree.branches.get(screen ?? '')?.node
  // What is turned is not level with the rulers.
  return !others.length && node?.type === 'frame' && !node.rotation ? screen : null
}

type Ruler = { zero: number; zoom: number; length: number; /** Where the selected layers begin and end. */ marked: [number, number] | null }

/** Draws a ruler. A canvas, because a hundred elements would have to be placed again for every step of the wheel. */
export function drawRuler(canvas: HTMLCanvasElement, way: 'across' | 'down', { zero, zoom, length, marked }: Ruler): void {
  const ratio = devicePixelRatio, [w, h] = way === 'across' ? [length, RULER] : [RULER, length], pen = canvas.getContext('2d')!
  const size = [Math.round(w * ratio), Math.round(h * ratio)] as const
  if (canvas.width !== size[0] || canvas.height !== size[1]) {
    [canvas.width, canvas.height] = size
    Object.assign(canvas.style, { width: `${w}px`, height: `${h}px` })
  }
  const css = getComputedStyle(canvas), color = (name: string) => css.getPropertyValue(name)
  const accent = color('--accent'), quiet = color('--quiet'), line = color('--line')
  pen.setTransform(ratio, 0, 0, ratio, 0, 0)
  pen.clearRect(0, 0, w, h)
  pen.font = `10px ${css.fontFamily}`
  pen.textBaseline = 'middle'
  const bar = (from: number, long: number, deep: number) => (way === 'across' ? pen.fillRect(from, RULER - deep, long, deep) : pen.fillRect(RULER - deep, from, deep, long))
  /** On the ruler at the side, numbers go up, so there the one after a line is the one that ends at it. */
  const write = (text: string, at: number, side: 'before' | 'after') => {
    if (way === 'across') {
      pen.textAlign = side === 'after' ? 'left' : 'right'
      return pen.fillText(text, side === 'after' ? at + GAP : at - GAP, RULER / 2 - 2)
    }
    pen.save()
    pen.translate(RULER / 2 - 2, side === 'after' ? at + GAP : at - GAP)
    pen.rotate(-Math.PI / 2)
    pen.textAlign = side === 'after' ? 'right' : 'left'
    pen.fillText(text, 0, 0)
    pen.restore()
  }
  const usual = way === 'across' ? 'after' : 'before', taken: [number, number][] = []
  /** What a number at a line covers. */
  const span = (text: string, at: number, side: 'before' | 'after'): [number, number] => {
    const long = pen.measureText(text).width + GAP
    return side === 'after' ? [at, at + long] : [at - long, at]
  }
  if (marked) {
    const [from, to] = marked
    pen.globalAlpha = 0.14
    pen.fillStyle = accent
    bar(from, to - from, RULER)
    pen.globalAlpha = 1
    bar(from, 1, RULER)
    bar(to - 1, 1, RULER)
    for (const [at, side] of [[from, 'before'], [to, 'after']] as const) {
      const text = String(Math.round((at - zero) / zoom) + 0)
      write(text, at, side)
      taken.push(span(text, at, side))
    }
  }
  for (const { at, value } of ticks(zero, zoom, length)) {
    pen.fillStyle = value === null ? line : quiet
    bar(Math.round(at), 1, value === null ? 4 : 7)
    if (value === null) continue
    // The numbers of what is selected go first.
    const text = String(value), [a, b] = span(text, at, usual)
    if (!taken.some(([from, to]) => a < to + GAP && b > from - GAP)) write(text, at, usual)
  }
}
