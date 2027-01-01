import { freeId } from './draw.ts'
import type { Op } from './generated/Op.ts'
import type { Picture } from './generated/Picture.ts'
import type { Shape } from './generated/Shape.ts'
import type { Box, Point } from './drag.ts'
import { closed } from './pen.ts'
import type { Tree } from './tree.ts'

/** Where the window gets a picture from, at most 2,000 px large. src-tauri/src/pictures.rs answers it. */
export const address = (file: string) => `picture://localhost/${encodeURIComponent(file)}`

/** The same with the light, contrast and gray that a frame gives it, in this order. A `filter` in CSS would make it less sharp when it is zoomed. */
export function adjusted(picture: Picture): string {
  // What is typed is drawn before Rust has checked it, and a photo that Rust refuses would be gone.
  const asked = USUAL.filter(([name, usual, most]) => picture[name] !== usual && picture[name] >= 0 && picture[name] <= most)
  return address(picture.file) + (asked.length ? `?${asked.map(([name]) => `${name}=${picture[name]}`).join('&')}` : '')
}
/** What each of these is when the photo stays as it is, and the most it can be. */
const USUAL = [['brightness', 1, 4], ['contrast', 1, 4], ['grayscale', 0, 1]] as const

/** The picture that is saved after cropping it: only the part that shows is new. */
export const cut = (saved: Picture, { x, y, zoom }: Picture): Picture => ({ ...saved, x, y, zoom })

type Size = { w: number; h: number }
/** A picture that is kept, and how large it is. */
export type Photo = Size & { file: string; /** What it was called before, when it is kept under another name. */ name?: string }
/** The size of a frame. A side is null when it is as long as what is in the frame. */
type Room = { [side in keyof Size]: number | null }
/** Where photos go: into a frame that is there, or into new ones at a point in `parent`. In a row or column that is `index`. */
export type Spot = { into: string; box: Room } | { parent: string | null; x: number; y: number; /** What there is for the photos in the parent. */ room: Room | null; index?: number }

/** The longest side of a new photo. */
const LONGEST = 800
/** How far a photo is from the one before it, when several are dropped together. */
const STEP = 24

export function fit({ w, h }: Size, room: Size): Size {
  const scale = Math.min(1, room.w / w, room.h / h), side = (length: number) => Math.max(1, Math.round(length * scale))
  return { w: side(w), h: side(h) }
}

/** The sides that a frame needs to show all of a photo, because it has none of its own. A picture gives it no size. */
function missing(photo: Size, { w, h }: Room): Partial<Size> {
  const size = fit(photo, { w: LONGEST, h: LONGEST }), side = (length: number) => Math.max(1, Math.round(length))
  return {
    ...(w === null && { w: h === null ? size.w : side(h * photo.w / photo.h) }),
    ...(h === null && { h: w === null ? size.h : side(w * photo.h / photo.w) }),
  }
}

const stem = (file: string) => file.replace(/\.\w+$/, '')

/** What puts photos in a design, as one step, and the layer to select after that. */
export function photoOps(tree: Tree, spot: Spot, photos: Photo[]): { ops: Op[]; id: string } {
  if ('into' in spot) {
    const { into, box } = spot
    return { id: into, ops: photos.slice(0, 1).map((photo) => ({ op: 'update', id: into, props: { picture: { file: photo.file }, ...missing(photo, box) } })) }
  }
  const { parent, room, index } = spot, taken = new Set([...tree.taken, ...tree.branches.keys()]), flows = index !== undefined
  let id = ''
  const ops = photos.map((photo, i) => {
    id = freeId(taken, 'photo')
    taken.add(id)
    // A row or column grows with what is in it, so only its width is a limit.
    const size = fit(photo, { w: Math.min(LONGEST, room?.w ?? LONGEST), h: flows ? LONGEST : Math.min(LONGEST, room?.h ?? LONGEST) })
    const start = (at: number, length: number, all: number | null | undefined) => {
      const free = Math.round(at - length / 2) + i * STEP
      return all == null ? free :Math.max(0, Math.min(free, Math.floor(all - length)))
    }
    const place = flows ? {} : { x: start(spot.x, size.w, room?.w), y: start(spot.y, size.h, room?.h) }
    const node = { id, name: stem(photo.name ?? '') || stem(photo.file), type: 'frame', ...place, ...size, picture: { file: photo.file } }
    // Rust fills in the rest.
    return { op: 'create', parent, ...(flows && { index: index + i }), node } as unknown as Op
  })
  return { ops, id }
}

/** Where the whole photo is in its frame, which shows a part of it. */
export function sheet({ x, y, zoom }: Picture, photo: Size, frame: Size): Box {
  const over = beyond(zoom, photo, frame)
  return { x: -x * over.w + 0, y: -y * over.h + 0, w: frame.w + over.w, h: frame.h + over.h }
}

/** What puts an outline on the photo, as the `transform` of its path. */
export function laid({ viewBox: [left, top, w, h] }: Shape, on: Box): string {
  const n = (value: number) => String(Number(value.toPrecision(8)) + 0)
  return `translate(${n(on.x)} ${n(on.y)}) scale(${n(on.w / w)} ${n(on.h / h)}) translate(${n(-left)} ${n(-top)})`
}

/** Where a point of the frame is in the outline of what is in front. */
export function onPhoto(picture: Picture, photo: Size, frame: Size, { x, y }: Point): Point {
  const on = sheet(picture, photo, frame), [left, top, w, h] = picture.front!.viewBox
  return { x: left + (x - on.x) / on.w * w, y: top + (y - on.y) / on.h * h }
}

/** Whether it has a part in front, and is of a kind that one may see through. Then clear.ts knows if that is so. */
export const canBeClear = ({ file, front }: Picture): boolean => !!front && !file.endsWith('.jpg')

/** The part that is left out is where all of these lie over each other, so it is smaller on every side. Else a line would show where it meets the part in front. */
export const SHIFTS = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const

/**
 * A picture as large as `size` to use as a mask, with a hole for what is in front. What can be seen through must not be
 * there twice, or soft hair is darker in that part. `place` is the transform of the path, and `by` how much smaller the
 * hole is than that. A picture, because WebKit takes no mask from the page itself, and a clip cannot leave out a path
 * that crosses itself.
 */
export function hole(path: string, place: string, { w, h }: Size, by = 1): string {
  // It was never checked. A browser draws a path up to the first thing that is none.
  const d = path.replace(/[^\w \t\r\n.,+-].*$/s, ''), all = `d="M0 0H${w}V${h}H0Z"`
  const [first, ...rest] = SHIFTS.map(([x, y]) => `<path d="${d}" transform="translate(${x * by} ${y * by}) ${place}"/>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${rest.map((one, i) => `<clipPath id="c${i}">${one}</clipPath>`).join('')}`
    + `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}"><path fill="#fff" ${all}/>${rest.map((_, i) => `<g clip-path="url(#c${i})">`).join('')}${first}${'</g>'.repeat(rest.length)}</mask><path ${all} mask="url(#m)"/></svg>`
}

/** A photo in the design, and where it is on the canvas. */
export type Seen = { id: string; picture: Picture; at: Box & { angle: number } }
/** Whether an outline that was begun on one still fits. An agent can change the photo while someone draws around it. */
export function isSame(before: Seen, now: Seen | null): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5
  return now !== null && before.id === now.id && (['file', 'x', 'y', 'zoom'] as const).every((key) => before.picture[key] === now.picture[key])
    && (['x', 'y', 'w', 'h', 'angle'] as const).every((key) => near(before.at[key], now.at[key]))
}

/** The smallest area that someone can mean to draw around, in pixels of the screen. */
const SPECK = 16
/** The outline on the photo of what the hand went around on its frame. Null if there is nothing in it. `zoom` is how large the canvas is shown, because the hand is as steady on any. */
export function traced(picture: Picture, photo: Size, frame: Size, dots: readonly Point[], zoom = 1): Shape | null {
  const area = dots.reduce((all, a, i) => { const b = dots[(i + 1) % dots.length]!; return all + a.x * b.y - b.x * a.y }, 0) / 2
  if (Math.abs(area) * zoom ** 2 < SPECK) return null
  const on = sheet(picture, photo, frame), scale = photo.w / on.w
  return { path: closed(dots.map(({ x, y }) => ({ x: (x - on.x) * scale, y: (y - on.y) * scale })), scale / 2 / zoom), viewBox: [0, 0, photo.w, photo.h] }
}

const MOST_ZOOM = 10
/** How much of a photo does not fit in its frame, in pixels. */
function beyond(zoom: number, photo: Size, frame: Size): Size {
  const scale = Math.max(frame.w / photo.w, frame.h / photo.h) * zoom
  return { w: photo.w * scale - frame.w, h: photo.h * scale - frame.h }
}
/** A part from 0 to 1. Where nothing is left over, any part looks the same, so it stays as it was. */
const part = (start: number, over: number, old: number) => (over < 0.01 ? old : Math.round(Math.min(1, Math.max(0, start / over)) * 1000) / 1000)

/** The part of a photo that shows after it is dragged by so many pixels of its frame. */
export function panned(picture: Picture, photo: Size, frame: Size, by: { x: number; y: number }): Picture {
  const over = beyond(picture.zoom, photo, frame)
  return { ...picture, x: part(picture.x * over.w - by.x, over.w, picture.x), y: part(picture.y * over.h - by.y, over.h, picture.y) }
}

/** Another zoom, with what is at one point of the frame staying there. */
export function zoomed(picture: Picture, photo: Size, frame: Size, at: { x: number; y: number }, next: number): Picture {
  const zoom = Math.round(Math.min(MOST_ZOOM, Math.max(1, next)) * 1000) / 1000, grows = zoom / picture.zoom
  const old = beyond(picture.zoom, photo, frame), over = beyond(zoom, photo, frame)
  return {
    ...picture, zoom,
    x: part((at.x + picture.x * old.w) * grows - at.x, over.w, picture.x),
    y: part((at.y + picture.y * old.h) * grows - at.y, over.h, picture.y),
  }
}
