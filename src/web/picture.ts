import { freeId } from './draw.ts'
import type { Op } from './generated/Op.ts'
import type { Picture } from './generated/Picture.ts'
import type { Node } from './node.ts'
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

/** An empty frame that only lays grain over what is behind it, so that a photo is not meant for it. */
export const isVeil = (node: Node | undefined): boolean =>
  node?.type === 'frame' && node.grain > 0 && !node.children.length && !node.fill && !node.stroke && !node.picture && !node.glass && !node.shadows.length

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
